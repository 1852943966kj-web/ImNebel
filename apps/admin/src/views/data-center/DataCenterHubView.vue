<template>
  <div class="dc-hub">
    <PageHeader
      v-if="activeTab === 'overview'"
      title="数据生产中心"
      description="沿着数据接入、数据集、分析表、看板和发布的生产链路推进工作"
    />
    <a-card :bordered="false" class="dc-tabs-card">
      <a-tabs v-model:activeKey="activeTab" type="card" size="large">
        <a-tab-pane key="overview" tab="总览">
          <PageStatePanel :state="pageState" @retry="retryPage" @login="handleLogin">
            <div class="dc-stats-row">
              <div class="dc-stat-card">
                <div class="dc-stat-icon sources"><DatabaseOutlined /></div>
                <div class="dc-stat-info">
                  <div class="dc-stat-value">{{ stats.sources }}</div>
                  <div class="dc-stat-label">数据源</div>
                </div>
              </div>
              <div class="dc-stat-card">
                <div class="dc-stat-icon datasets"><TableOutlined /></div>
                <div class="dc-stat-info">
                  <div class="dc-stat-value">{{ stats.datasets }}</div>
                  <div class="dc-stat-label">数据集/字段</div>
                </div>
              </div>
              <div class="dc-stat-card">
                <div class="dc-stat-icon analysis"><BuildOutlined /></div>
                <div class="dc-stat-info">
                  <div class="dc-stat-value">{{ stats.analysisTables }}</div>
                  <div class="dc-stat-label">分析表</div>
                </div>
              </div>
              <div class="dc-stat-card">
                <div class="dc-stat-icon dashboards"><BarChartOutlined /></div>
                <div class="dc-stat-info">
                  <div class="dc-stat-value">{{ stats.dashboards }}</div>
                  <div class="dc-stat-label">看板</div>
                </div>
              </div>
            </div>

            <div class="dc-pipeline">
              <h2 class="dc-section-title">生产链路</h2>
              <p class="dc-section-desc">数据接入 → 数据集/字段 → 分析表 → 看板 → 发布。每一步只显示当前可执行的下一步。</p>
              <div class="dc-steps">
                <div
                  v-for="step in productionSteps"
                  :key="step.key"
                  class="dc-step-card"
                  :class="{ 'dc-step-card--disabled': step.disabled }"
                >
                  <div class="dc-step-number" :class="{ disabled: step.disabled }">{{ step.order }}</div>
                  <div class="dc-step-content">
                    <div class="dc-step-header">
                      <h3>{{ step.title }}</h3>
                      <a-tag class="dc-step-status" :color="productionStepStatusColor(step.status)">
                        {{ step.statusLabel }}
                      </a-tag>
                    </div>
                    <p>{{ step.description }}</p>
                    <div v-if="step.disabledReason" class="dc-step-meta">{{ step.disabledReason }}</div>
                    <a-button
                      :type="step.disabled ? 'default' : 'primary'"
                      size="small"
                      :disabled="step.disabled"
                      :aria-label="step.actionLabel"
                      @click="openProductionStep(step.key)"
                      @keydown.enter.prevent="openProductionStep(step.key)"
                      @keydown.space.prevent="openProductionStep(step.key)"
                    >
                      {{ step.actionLabel }}
                    </a-button>
                  </div>
                </div>
              </div>
            </div>

            <div class="dc-quick-actions">
              <a-card :bordered="false" class="dc-action-card">
                <a-button
                  type="link"
                  block
                  class="dc-action-card__button"
                  @click="activeTab = 'sources'"
                  @keydown.enter.prevent="activeTab = 'sources'"
                  @keydown.space.prevent="activeTab = 'sources'"
                >
                  <div class="dc-action-content">
                  <PlusCircleOutlined class="dc-action-icon" />
                  <div>
                    <div class="dc-action-title">接入数据源</div>
                    <div class="dc-action-desc">连接数据库或上传文件</div>
                  </div>
                  </div>
                </a-button>
              </a-card>
              <a-card :bordered="false" class="dc-action-card">
                <a-button
                  type="link"
                  block
                  class="dc-action-card__button"
                  @click="router.push('/analysis/tables')"
                  @keydown.enter.prevent="router.push('/analysis/tables')"
                  @keydown.space.prevent="router.push('/analysis/tables')"
                >
                  <div class="dc-action-content">
                  <BuildOutlined class="dc-action-icon" />
                  <div>
                    <div class="dc-action-title">创建分析表</div>
                    <div class="dc-action-desc">把数据集加工成可复用图表</div>
                  </div>
                  </div>
                </a-button>
              </a-card>
              <a-card :bordered="false" class="dc-action-card">
                <a-button
                  type="link"
                  block
                  class="dc-action-card__button"
                  @click="router.push('/dashboard-center/dashboards')"
                  @keydown.enter.prevent="router.push('/dashboard-center/dashboards')"
                  @keydown.space.prevent="router.push('/dashboard-center/dashboards')"
                >
                  <div class="dc-action-content">
                  <BarChartOutlined class="dc-action-icon" />
                  <div>
                    <div class="dc-action-title">新建看板</div>
                    <div class="dc-action-desc">使用分析表组装业务页面</div>
                  </div>
                  </div>
                </a-button>
              </a-card>
            </div>
          </PageStatePanel>
        </a-tab-pane>

        <a-tab-pane key="sources" tab="数据源">
          <DataSourcesView />
        </a-tab-pane>

        <a-tab-pane key="datasets" tab="数据集">
          <DatasetsView />
        </a-tab-pane>

        <a-tab-pane key="fields" tab="字段治理">
          <FieldsView />
          <a-divider style="margin: 32px 0 20px" />
          <ComputedFieldsView />
        </a-tab-pane>
      </a-tabs>
    </a-card>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import {
  DatabaseOutlined,
  TableOutlined,
  BarChartOutlined,
  BuildOutlined,
  PlusCircleOutlined,
} from '@ant-design/icons-vue';
import { get } from '@/utils/request';
import { listDataSources, listDatasets } from '@/services/dataCenter';
import { listDashboards } from '@/services/dashboardCenter';
import PageHeader from '../components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';
import DataSourcesView from './DataSourcesView.vue';
import DatasetsView from './DatasetsView.vue';
import FieldsView from './FieldsView.vue';
import ComputedFieldsView from './ComputedFieldsView.vue';

type ProductionStepKey = 'sources' | 'datasets' | 'analysis' | 'dashboard' | 'publish';

const router = useRouter();
const route = useRoute();
const validTabs = new Set(['overview', 'sources', 'datasets', 'fields']);
const activeTab = ref(validTabs.has(String(route.query.tab)) ? String(route.query.tab) : 'overview');

const stats = ref({ sources: 0, datasets: 0, analysisTables: 0, dashboards: 0 });
const statsLoading = ref(true);
const statsError = ref<unknown>();
let latestStatsRequestId = 0;
const pageState = computed(() => resolvePageState({
  pending: statsLoading.value,
  authorized: Boolean(localStorage.getItem('accessToken')),
  error: statsError.value,
  emptyTitle: '暂无生产链路信息',
  emptyDescription: '接入数据源后即可按五步链路继续。',
  emptyActionLabel: '接入数据源',
}));

const productionSteps = computed(() => {
  const hasSources = stats.value.sources > 0;
  const hasDatasets = stats.value.datasets > 0;
  const hasAnalysis = stats.value.analysisTables > 0;
  const hasDashboards = stats.value.dashboards > 0;
  return [
    {
      key: 'sources' as const,
      order: 1,
      title: '数据接入',
      description: '连接数据库或上传 Excel/CSV，建立原始数据连接。',
      status: hasSources ? 'done' : 'active',
      statusLabel: hasSources ? '已接入' : '下一步',
      actionLabel: hasSources ? '管理数据源' : '接入数据源',
      disabled: false,
    },
    {
      key: 'datasets' as const,
      order: 2,
      title: '数据集/字段',
      description: '选择数据表，维护业务字段名、类型和计算字段。',
      status: hasDatasets ? 'done' : hasSources ? 'active' : 'pending',
      statusLabel: hasDatasets ? '已创建' : hasSources ? '可创建' : '需先接入数据',
      actionLabel: hasDatasets ? '管理数据集' : '创建数据集',
      disabled: !hasSources,
      disabledReason: hasSources ? '' : '需先完成数据接入',
    },
    {
      key: 'analysis' as const,
      order: 3,
      title: '分析表',
      description: '把数据集加工为分析步骤和图表，作为看板的内容来源。',
      status: hasAnalysis ? 'done' : hasDatasets ? 'active' : 'pending',
      statusLabel: hasAnalysis ? '已创建' : hasDatasets ? '可创建' : '需先创建数据集',
      actionLabel: '创建分析表',
      disabled: !hasDatasets,
      disabledReason: hasDatasets ? '' : '需先创建数据集/字段',
    },
    {
      key: 'dashboard' as const,
      order: 4,
      title: '看板',
      description: '用分析表组装可浏览、可筛选、可发布的看板。',
      status: hasDashboards ? 'done' : hasAnalysis ? 'active' : 'pending',
      statusLabel: hasDashboards ? '已创建' : hasAnalysis ? '可新建' : '需先创建分析表',
      actionLabel: hasAnalysis ? '新建看板' : '创建分析表',
      disabled: !hasAnalysis,
      disabledReason: hasAnalysis ? '' : '看板需要先有分析表作为内容来源',
    },
    {
      key: 'publish' as const,
      order: 5,
      title: '发布',
      description: '配置目录、分类、受众和数据权限，把看板发布到门户。',
      status: hasDashboards ? 'active' : 'pending',
      statusLabel: hasDashboards ? '可发布' : '需先新建看板',
      actionLabel: '前往发布中心',
      disabled: !hasDashboards,
      disabledReason: hasDashboards ? '' : '需先新建看板',
    },
  ];
});

async function loadStats() {
  const requestId = ++latestStatsRequestId;
  statsLoading.value = true;
  statsError.value = undefined;
  try {
    const [sources, datasets, analysisTables, dashboards] = await Promise.all([
      listDataSources('', 1, 1),
      listDatasets('', undefined, 1, 1),
      get<{ total: number }>('/api/admin/analysis-tables?pageNo=1&pageSize=1'),
      listDashboards('', undefined, undefined, 1, 1),
    ]);
    if (requestId !== latestStatsRequestId) return;
    stats.value = {
      sources: sources.total ?? 0,
      datasets: datasets.total ?? 0,
      analysisTables: analysisTables.total ?? 0,
      dashboards: dashboards.total ?? 0,
    };
  } catch (error) {
    if (requestId !== latestStatsRequestId) return;
    statsError.value = error;
    message.error(error instanceof Error ? error.message : '加载数据中心概览失败');
  } finally {
    if (requestId === latestStatsRequestId) statsLoading.value = false;
  }
}

function retryPage() {
  void loadStats();
}

function handleLogin() {
  void router.push('/login');
}

function openProductionStep(step: ProductionStepKey) {
  const target = productionSteps.value.find((item) => item.key === step);
  if (target?.disabled) return;
  if (step === 'sources') activeTab.value = 'sources';
  else if (step === 'datasets') activeTab.value = 'datasets';
  else if (step === 'analysis') void router.push('/analysis/tables');
  else if (step === 'dashboard') void router.push('/dashboard-center/dashboards');
  else if (step === 'publish') void router.push('/publish-center/dashboards');
}

function productionStepStatusColor(status: string) {
  if (status === 'done') return 'green';
  if (status === 'active') return 'blue';
  return 'default';
}

onMounted(() => { void loadStats(); });
watch(activeTab, (tab) => {
  if (tab === 'overview') void loadStats();
});
watch(() => route.query.tab, (tab) => {
  const nextTab = String(tab || 'overview');
  if (validTabs.has(nextTab)) activeTab.value = nextTab;
});
</script>

<style scoped>
.dc-hub { margin: 0 auto; color: var(--product-text-primary); }

.dc-tabs-card { border-radius: var(--product-glass-radius-panel); }

.dc-stats-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 28px;
  padding: 20px 24px;
  background: var(--product-glass-panel-background);
  border: 1px solid var(--product-glass-border);
  border-radius: var(--product-glass-radius-panel);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}
.dc-stat-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 18px;
  background: var(--product-glass-control-background);
  border: 1px solid var(--product-glass-border);
  border-radius: 18px;
  transition: background 0.15s;
}
.dc-stat-card:hover { background: var(--product-glass-accent); }
.dc-stat-icon {
  width: 40px;
  height: 40px;
  border-radius: 15px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  flex-shrink: 0;
}
.dc-stat-icon.sources { background: var(--product-glass-accent); color: var(--color-primary); }
.dc-stat-icon.datasets { background: var(--product-color-warning-soft); color: var(--product-color-warning); }
.dc-stat-icon.analysis { background: var(--product-glass-accent); color: var(--color-primary); }
.dc-stat-icon.dashboards { background: var(--product-color-positive-soft); color: var(--product-color-positive); }
.dc-stat-info { min-width: 0; }
.dc-stat-value { font-size: 28px; font-weight: 900; color: var(--color-text); line-height: 1.2; }
.dc-stat-label { font-size: 12px; color: var(--color-text-secondary); margin-top: 2px; }

.dc-pipeline { margin-bottom: 20px; }
.dc-section-title { font-size: 20px; font-weight: 900; color: var(--color-text); margin-bottom: 4px; }
.dc-section-desc { font-size: 13px; color: var(--color-text-secondary); margin: 0 0 16px; }
.dc-steps { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
.dc-step-card {
  min-height: 206px;
  background: var(--product-glass-panel-background);
  border: 1px solid var(--product-glass-border);
  border-radius: 20px;
  padding: 18px;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, box-shadow 0.15s;
  display: flex;
  gap: 12px;
}
.dc-step-card:hover {
  background: var(--product-glass-accent);
  border-color: var(--color-primary);
  box-shadow: inset 0 0 0 1px var(--product-glass-border);
}
.dc-step-card--disabled { cursor: not-allowed; }
.dc-step-card--disabled:hover {
  background: var(--product-glass-panel-background);
  border-color: var(--product-glass-border);
  box-shadow: none;
}
.dc-step-number {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--color-primary);
  color: var(--product-text-on-accent);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 700;
  flex-shrink: 0;
}
.dc-step-number.disabled { background: var(--product-border-strong); }
.dc-step-content { flex: 1; min-width: 0; }
.dc-step-header { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; flex-wrap: wrap; }
.dc-step-header h3 { margin: 0; font-size: 14px; font-weight: 600; color: var(--color-text); }
.dc-step-content p { margin: 0 0 10px; font-size: 12px; color: var(--color-text-secondary); line-height: 1.5; }
.dc-step-meta { font-size: 12px; color: var(--product-color-warning); margin-bottom: 10px; line-height: 1.5; }
.dc-step-content :deep(.ant-btn) { font-size: 12px; height: 28px; padding: 0 12px; }

.dc-quick-actions { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
.dc-action-card { transition: background 0.15s; border-radius: 20px; }
.dc-action-card:hover { background: var(--product-glass-accent); }
.dc-action-card__button { height: auto; padding: 0; text-align: left; }
.dc-action-content { display: flex; align-items: center; gap: 12px; }
.dc-action-icon { font-size: 24px; color: var(--color-primary); }
.dc-action-title { font-size: 14px; font-weight: 860; color: var(--color-text); }
.dc-action-desc { font-size: 12px; color: var(--color-text-secondary); margin-top: 2px; }

.dc-step-status { margin-inline-end: 0; font-size: 11px; }

@media (max-width: 1100px) {
  .dc-stats-row,
  .dc-steps,
  .dc-quick-actions {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .dc-stats-row,
  .dc-steps,
  .dc-quick-actions {
    grid-template-columns: 1fr;
  }
}
</style>
