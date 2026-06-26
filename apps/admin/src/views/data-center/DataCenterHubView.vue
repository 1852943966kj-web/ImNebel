<template>
  <div class="dc-hub">
    <a-card :bordered="false" class="dc-tabs-card">
      <a-tabs v-model:activeKey="activeTab" type="card" size="large">
        <!-- Tab 1: 总览 -->
        <a-tab-pane key="overview" tab="总览">
          <!-- 顶部统计条 -->
          <div class="dc-stats-row">
            <div class="dc-stat-card">
              <div class="dc-stat-icon sources"><DatabaseOutlined /></div>
              <div class="dc-stat-info">
                <div class="dc-stat-value">{{ stats.sources }}</div>
                <div class="dc-stat-label">数据源</div>
              </div>
            </div>
            <div class="dc-stat-connector"><ArrowRightOutlined /></div>
            <div class="dc-stat-card">
              <div class="dc-stat-icon datasets"><TableOutlined /></div>
              <div class="dc-stat-info">
                <div class="dc-stat-value">{{ stats.datasets }}</div>
                <div class="dc-stat-label">数据集</div>
              </div>
            </div>
            <div class="dc-stat-connector"><ArrowRightOutlined /></div>
            <div class="dc-stat-card">
              <div class="dc-stat-icon dashboards"><BarChartOutlined /></div>
              <div class="dc-stat-info">
                <div class="dc-stat-value">{{ stats.dashboards }}</div>
                <div class="dc-stat-label">可搭建看板</div>
              </div>
            </div>
          </div>

          <!-- 三步流水线 -->
          <div class="dc-pipeline">
            <h2 class="dc-section-title">数据接入流程</h2>
            <p class="dc-section-desc">三步完成数据接入，即可前往看板中心搭建看板</p>
            <div class="dc-steps">
              <div class="dc-step-card" @click="activeTab = 'sources'">
                <div class="dc-step-number">1</div>
                <div class="dc-step-content">
                  <div class="dc-step-header">
                    <LinkOutlined class="dc-step-icon" />
                    <h3>连接数据源</h3>
                    <span class="dc-step-status dc-step-status--done">已完成</span>
                    <span class="dc-step-status dc-step-status--pending">待配置</span>
                  </div>
                  <p>接入数据库或上传Excel/CSV文件，建立数据连接</p>
                  <div class="dc-step-meta" v-if="stats.sources > 0">已接入 <strong>{{ stats.sources }}</strong> 个数据源</div>
                  <a-button type="primary" size="small">{{ stats.sources > 0 ? '管理数据源' : '开始接入' }}</a-button>
                </div>
              </div>
              <div class="dc-step-card" @click="activeTab = 'datasets'">
                <div class="dc-step-number" :class="{ disabled: stats.sources === 0 }">2</div>
                <div class="dc-step-content">
                  <div class="dc-step-header">
                    <BuildOutlined class="dc-step-icon" />
                    <h3>创建数据集</h3>
                    <span class="dc-step-status dc-step-status--done">已完成</span>
                    <span class="dc-step-status dc-step-status--active">可创建</span>
                    <span class="dc-step-status dc-step-status--pending">需先接入数据源</span>
                  </div>
                  <p>从数据源中选择数据表，定义业务字段名称和类型</p>
                  <div class="dc-step-meta" v-if="stats.datasets > 0">已创建 <strong>{{ stats.datasets }}</strong> 个数据集</div>
                  <a-button :type="stats.sources > 0 ? 'primary' : 'default'" size="small" :disabled="stats.sources === 0">{{ stats.datasets > 0 ? '管理数据集' : '创建数据集' }}</a-button>
                </div>
              </div>
              <div class="dc-step-card" @click="activeTab = 'fields'">
                <div class="dc-step-number" :class="{ disabled: stats.datasets === 0 }">3</div>
                <div class="dc-step-content">
                  <div class="dc-step-header">
                    <SettingOutlined class="dc-step-icon" />
                    <h3>配置字段</h3>
                    <span class="dc-step-status dc-step-status--active">可配置</span>
                    <span class="dc-step-status dc-step-status--pending">需先创建数据集</span>
                  </div>
                  <p>设置业务字段名称、数据类型、计算字段和显示格式</p>
                  <a-button :type="stats.datasets > 0 ? 'primary' : 'default'" size="small" :disabled="stats.datasets === 0">配置字段</a-button>
                </div>
              </div>
            </div>
          </div>

          <!-- 快捷入口 -->
          <div class="dc-quick-actions">
            <a-card :bordered="false" class="dc-action-card" @click="activeTab = 'sources'">
              <div class="dc-action-content">
                <PlusCircleOutlined class="dc-action-icon" />
                <div>
                  <div class="dc-action-title">接入新数据</div>
                  <div class="dc-action-desc">连接数据库或上传文件</div>
                </div>
              </div>
            </a-card>
            <a-card :bordered="false" class="dc-action-card" @click="router.push('/dashboard-center/dashboards')">
              <div class="dc-action-content">
                <BarChartOutlined class="dc-action-icon" />
                <div>
                  <div class="dc-action-title">前往看板中心</div>
                  <div class="dc-action-desc">使用数据集搭建看板</div>
                </div>
              </div>
            </a-card>
          </div>
        </a-tab-pane>

        <!-- Tab 2: 数据源 -->
        <a-tab-pane key="sources" tab="数据源">
          <DataSourcesView />
        </a-tab-pane>

        <!-- Tab 3: 数据集 -->
        <a-tab-pane key="datasets" tab="数据集">
          <DatasetsView />
        </a-tab-pane>

        <!-- Tab 4: 字段治理 + 计算字段 -->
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
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import {
  DatabaseOutlined, TableOutlined, BarChartOutlined,
  ArrowRightOutlined, LinkOutlined, BuildOutlined,
  SettingOutlined, PlusCircleOutlined,
} from '@ant-design/icons-vue';
import { listDataSources, listDatasets } from '@/services/dataCenter';
import { listDashboards } from '@/services/dashboardCenter';
import DataSourcesView from './DataSourcesView.vue';
import DatasetsView from './DatasetsView.vue';
import FieldsView from './FieldsView.vue';
import ComputedFieldsView from './ComputedFieldsView.vue';

const router = useRouter();
const activeTab = ref('overview');

const stats = ref({ sources: 0, datasets: 0, dashboards: 0 });

async function loadStats() {
  try {
    const [sources, datasets, dashboards] = await Promise.all([
      listDataSources('', 1, 1).catch(() => ({ total: 0 })),
      listDatasets('', undefined, 1, 1).catch(() => ({ total: 0 })),
      listDashboards('', undefined, undefined, 1, 1).catch(() => ({ total: 0 })),
    ]);
    stats.value.sources = sources.total ?? 0;
    stats.value.datasets = datasets.total ?? 0;
    stats.value.dashboards = dashboards.total ?? 0;
  } catch { /* 静默失败 */ }
}

onMounted(() => { loadStats(); });
</script>

<style scoped>
.dc-hub { max-width: 1200px; margin: 0 auto; }

.dc-tabs-card { border-radius: var(--radius); }

/* === 统计卡片行 === */
.dc-stats-row {
  display: flex; align-items: center; gap: 16px;
  margin-bottom: 28px; padding: 20px 24px;
  background: var(--color-bg-card);
  border-radius: var(--radius); border: 1px solid var(--color-border);
}
.dc-stat-card {
  flex: 1; display: flex; align-items: center; gap: 12px;
  padding: 14px 18px; background: var(--color-bg-page); border-radius: var(--radius);
  transition: background 0.15s;
}
.dc-stat-card:hover { background: #eef0ff; }
.dc-stat-icon {
  width: 40px; height: 40px; border-radius: var(--radius);
  display: flex; align-items: center; justify-content: center;
  font-size: 18px; flex-shrink: 0;
}
.dc-stat-icon.sources { background: #eef0ff; color: var(--color-primary); }
.dc-stat-icon.datasets { background: #fff7ed; color: #f59e0b; }
.dc-stat-icon.dashboards { background: #ecfdf5; color: #10b981; }
.dc-stat-info { min-width: 0; }
.dc-stat-value { font-size: 24px; font-weight: 700; color: var(--color-text); line-height: 1.2; }
.dc-stat-label { font-size: 12px; color: var(--color-text-secondary); margin-top: 2px; }
.dc-stat-connector { display: none; }

/* === 流程步骤 === */
.dc-pipeline { margin-bottom: 20px; }
.dc-section-title { font-size: 16px; font-weight: 600; color: var(--color-text); margin-bottom: 4px; }
.dc-section-desc { font-size: 13px; color: var(--color-text-secondary); margin-bottom: 16px; margin-top: 0; }
.dc-steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
.dc-step-card {
  background: var(--color-bg-card); border: 1px solid var(--color-border); border-radius: var(--radius);
  padding: 20px; cursor: pointer; transition: background 0.15s; display: flex; gap: 12px;
}
.dc-step-card:hover { background: var(--color-bg-page); }
.dc-step-number {
  width: 28px; height: 28px; border-radius: 50%; background: var(--color-primary);
  color: #fff; display: flex; align-items: center; justify-content: center;
  font-size: 13px; font-weight: 700; flex-shrink: 0;
}
.dc-step-number.disabled { background: #d1d5db; }
.dc-step-content { flex: 1; min-width: 0; }
.dc-step-header { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
.dc-step-header h3 { margin: 0; font-size: 14px; font-weight: 600; color: var(--color-text); }
.dc-step-icon { font-size: 15px; color: var(--color-primary); }
.dc-step-content p { margin: 0 0 10px 0; font-size: 12px; color: var(--color-text-secondary); line-height: 1.5; }
.dc-step-meta { font-size: 12px; color: var(--color-text); margin-bottom: 10px; }

/* 步骤卡片内按钮 */
.dc-step-content :deep(.ant-btn) {
  font-size: 12px; height: 28px; padding: 0 12px;
}

/* === 快捷入口 === */
.dc-quick-actions { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; }
.dc-action-card { cursor: pointer; transition: background 0.15s; border-radius: var(--radius); }
.dc-action-card:hover { background: var(--color-bg-page); }
.dc-action-content { display: flex; align-items: center; gap: 12px; }
.dc-action-icon { font-size: 24px; color: var(--color-primary); }
.dc-action-title { font-size: 14px; font-weight: 600; color: var(--color-text); }
.dc-action-desc { font-size: 12px; color: var(--color-text-secondary); margin-top: 2px; }

/* 步骤状态标签 - CSS 小圆点 */
.dc-step-status { font-size: 11px; color: var(--color-text-secondary); display: inline-flex; align-items: center; gap: 4px; }
.dc-step-status::before { content: ""; width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
.dc-step-status--done::before { background: #10b981; }
.dc-step-status--active::before { background: var(--color-primary); }
.dc-step-status--pending::before { background: #d1d5db; }
</style>