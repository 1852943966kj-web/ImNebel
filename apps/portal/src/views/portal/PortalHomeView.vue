<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import { ClockCircleOutlined, EyeOutlined } from '@ant-design/icons-vue';
import { apiGet } from '../../services/api';
import ProductPageHeader from '@shared/components/ProductPageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';

interface DashboardItem {
  dashboardId: string;
  dashboardName: string;
  description: string;
  categoryName: string;
  updatedAt: string;
  thumbnail?: string;
}

const router = useRouter();
const route = useRoute();
const dashboards = ref<DashboardItem[]>([]);
const loading = ref(true);
const pageError = ref<unknown>(null);
const searchText = ref(typeof route.query.search === 'string' ? route.query.search : '');

watch(
  () => route.query.search,
  (search) => {
    searchText.value = typeof search === 'string' ? search : '';
  },
);

const filteredDashboards = computed(() => {
  const q = searchText.value.trim().toLowerCase();
  if (!q) return dashboards.value;
  return dashboards.value.filter(
    (d) =>
      d.dashboardName.toLowerCase().includes(q) ||
      (d.description && d.description.toLowerCase().includes(q))
  );
});

const pageState = computed(() => {
  const hasActiveQuery = Boolean(searchText.value.trim());
  return resolvePageState({
    pending: loading.value,
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: pageError.value,
    itemCount: filteredDashboards.value.length,
    hasActiveQuery,
    emptyTitle: hasActiveQuery ? '未找到匹配看板' : '暂无可用看板',
    emptyDescription: hasActiveQuery
      ? '请调整搜索条件后重试'
      : '当前没有可用看板，可刷新后重试或联系管理员',
    emptyActionLabel: hasActiveQuery ? '清除搜索' : '刷新',
  });
});

onMounted(async () => {
  await fetchDashboards();
});

async function fetchDashboards() {
  loading.value = true;
  pageError.value = null;
  try {
    const res = await apiGet<{ list: DashboardItem[]; total: number; pageNo: number; pageSize: number }>('/api/portal/dashboards');
    if (res.code === 0 && res.data) {
      dashboards.value = res.data.list;
    } else {
      throw new Error(res.message || '获取看板列表失败');
    }
  } catch (e: unknown) {
    pageError.value = e;
    message.error(e instanceof Error ? e.message : '网络错误，请稍后重试');
  } finally {
    loading.value = false;
  }
}

function retryPage() {
  void fetchDashboards();
}

function handleLogin() {
  void router.push('/login');
}

function handleEmptyAction() {
  if (searchText.value.trim()) {
    searchText.value = '';
    return;
  }
  void fetchDashboards();
}

function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateStr;
  }
}

</script>

<template>
  <div class="portal-home">
    <ProductPageHeader class="page-header" title="看板目录" description="浏览已发布且当前账号有权访问的业务看板">
      <template #title>
        <h1>看板目录</h1>
      </template>
      <template #actions>
        <a-input-search
          v-model:value="searchText"
          class="directory-search"
          placeholder="搜索看板名称或描述..."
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
          v-for="item in filteredDashboards"
          :key="item.dashboardId"
          :xs="24"
          :sm="12"
          :lg="8"
          :xl="6"
        >
          <router-link class="portal-dashboard-card__link" :to="`/dashboards/${item.dashboardId}`">
            <a-card
              hoverable
              class="portal-dashboard-card dashboard-card"
            >
              <a-tag
                v-if="item.categoryName"
                color="blue"
                class="card-category"
              >
                {{ item.categoryName }}
              </a-tag>
              <a-card-meta>
                <template #title>
                  <span class="card-title">{{ item.dashboardName }}</span>
                </template>
                <template #description>
                  <div class="card-desc">{{ item.description || '暂无描述' }}</div>
                </template>
              </a-card-meta>
              <div class="card-footer">
                <span class="card-time">
                  <ClockCircleOutlined aria-hidden="true" />
                  {{ formatDate(item.updatedAt) }}
                </span>
                <span class="card-action">
                  <EyeOutlined aria-hidden="true" /> 查看看板
                </span>
              </div>
            </a-card>
          </router-link>
        </a-col>
      </a-row>
    </PageStatePanel>
  </div>
</template>

<style scoped>
.portal-home {
  margin: 0 auto;
}

.directory-search {
  width: 280px;
  max-width: 100%;
}

.dashboard-card {
  min-height: 210px;
  border-radius: var(--product-glass-radius-panel);
  height: 100%;
  display: flex;
  flex-direction: column;
}

.dashboard-card :deep(.ant-card-body) {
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
  font-weight: 860;
  color: var(--product-text-primary);
}

.card-desc {
  font-size: 13px;
  color: var(--product-text-secondary);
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
  border-top: 1px solid var(--product-glass-inner-border);
}

.card-time {
  font-size: 12px;
  color: var(--product-text-muted);
}

.card-action {
  font-size: 13px;
  color: var(--product-color-primary);
}

@media (max-width: 767px) {
  .page-header {
    flex-direction: column;
  }

  .directory-search {
    width: 100%;
  }
}
</style>
