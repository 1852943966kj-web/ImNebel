<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { apiGet } from '../../stores/auth';

interface DashboardItem {
  dashboardId: number;
  dashboardName: string;
  description: string;
  categoryName: string;
  updatedAt: string;
  thumbnail?: string;
}

const router = useRouter();
const dashboards = ref<DashboardItem[]>([]);
const loading = ref(true);
const error = ref('');
const searchText = ref('');

const filteredDashboards = computed(() => {
  if (!searchText.value) return dashboards.value;
  const q = searchText.value.toLowerCase();
  return dashboards.value.filter(
    (d) =>
      d.dashboardName.toLowerCase().includes(q) ||
      (d.description && d.description.toLowerCase().includes(q))
  );
});

onMounted(async () => {
  await fetchDashboards();
});

async function fetchDashboards() {
  loading.value = true;
  error.value = '';
  try {
    const res = await apiGet<{ list: DashboardItem[]; total: number; pageNo: number; pageSize: number }>('/api/portal/dashboards');
    if (res.code === 0 && res.data) {
      dashboards.value = res.data.list;
    } else {
      error.value = res.message || '获取看板列表失败';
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

// Mock data for development
function useMockData() {
  dashboards.value = [
    { dashboardId: 1, dashboardName: '销售业绩概览', description: '查看各区域、各产品的销售业绩数据，包括销售额、利润等关键指标', categoryName: '销售', updatedAt: '2026-06-01T10:30:00Z' },
    { dashboardId: 2, dashboardName: '库存周转分析', description: '监控库存周转率、库存天数及异常库存预警', categoryName: '供应链', updatedAt: '2026-06-02T14:20:00Z' },
    { dashboardId: 3, dashboardName: '生产质量看板', description: '实时监控生产质量指标，包括良品率、缺陷分布等', categoryName: '生产', updatedAt: '2026-06-03T09:15:00Z' },
    { dashboardId: 4, dashboardName: '财务收支报表', description: '月度收支概览，费用分析及预算执行情况', categoryName: '财务', updatedAt: '2026-06-04T16:45:00Z' },
    { dashboardId: 5, dashboardName: '客户满意度分析', description: '客户满意度评分趋势及细分维度分析', categoryName: '客服', updatedAt: '2026-06-05T11:00:00Z' },
    { dashboardId: 6, dashboardName: '人力资源概况', description: '人员编制、流动率及培训完成情况', categoryName: '人力', updatedAt: '2026-06-05T08:30:00Z' },
  ];
  loading.value = false;
}
</script>

<template>
  <div class="portal-home">
    <div class="page-header">
      <h2>我的看板</h2>
      <div class="page-header-actions">
        <a-input-search
          v-model:value="searchText"
          placeholder="搜索看板名称或描述..."
          style="width: 280px"
          allow-clear
        />
      </div>
    </div>

    <!-- Loading state -->
    <div v-if="loading" class="loading-container">
      <a-spin size="large" tip="加载中..." />
    </div>

    <!-- Error state -->
    <div v-else-if="error" class="empty-state">
      <a-result
        status="error"
        title="加载失败"
        :sub-title="error"
      >
        <template #extra>
          <a-button type="primary" @click="fetchDashboards">重新加载</a-button>
          <a-button @click="useMockData">查看示例数据</a-button>
        </template>
      </a-result>
    </div>

    <!-- Empty state -->
    <div v-else-if="filteredDashboards.length === 0" class="empty-state">
      <a-empty description="暂无可用看板，请联系管理员" />
    </div>

    <!-- Dashboard grid -->
    <div v-else>
      <a-row :gutter="[16, 16]">
        <a-col
          v-for="item in filteredDashboards"
          :key="item.dashboardId"
          :xs="24"
          :sm="12"
          :lg="8"
          :xl="6"
        >
          <a-card
            hoverable
            class="dashboard-card"
            @click="goToDashboard(item.dashboardId)"
          >
            <a-tag
              color="blue"
              class="card-category"
              v-if="item.categoryName"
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
                <ClockCircleOutlined />
                {{ formatDate(item.updatedAt) }}
              </span>
              <span class="card-action">
                <EyeOutlined /> 查看
              </span>
            </div>
          </a-card>
        </a-col>
      </a-row>
    </div>
  </div>
</template>

<style scoped>
.portal-home {
  max-width: 1400px;
  margin: 0 auto;
}

.dashboard-card {
  border-radius: 8px;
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

.card-action {
  font-size: 13px;
  color: #1890ff;
}
</style>
