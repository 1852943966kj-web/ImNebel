<template>
  <div class="workspace">
    <section class="workspace-hero" aria-label="工作台欢迎区">
      <div>
        <h1>上午好，{{ currentUserName }}</h1>
        <p>继续推进数据接入、分析建模、看板制作与发布管理。</p>
      </div>
      <img class="workspace-hero__art" src="/product-frame/hero-visual.png" alt="数据看板 3D 插画" />
    </section>

    <section class="workspace-kpis" aria-label="今日概览">
      <article>
        <span>最近工作</span>
        <strong>{{ summary.recentWork.length }}</strong>
        <small>分析表与看板</small>
      </article>
      <article>
        <span>数据异常</span>
        <strong>{{ summary.dataAlerts.length }}</strong>
        <small>需要处理的同步状态</small>
      </article>
      <article>
        <span>待发布</span>
        <strong>{{ summary.pendingPublish.length }}</strong>
        <small>草稿或待配置看板</small>
      </article>
      <article>
        <span>快捷入口</span>
        <strong>{{ summary.quickActions.length }}</strong>
        <small>覆盖生产链路</small>
      </article>
    </section>

    <PageHeader
      title="工作台"
      description="继续最近任务，处理数据异常，并把看板推进到发布。"
    >
      <template #actions>
        <a-button @click="loadSummary">刷新</a-button>
      </template>
    </PageHeader>

    <PageStatePanel
      :state="pageState"
      @retry="loadSummary"
      @login="handleLogin"
    >
      <div class="workspace-grid">
        <a-card :bordered="false" class="workspace-card continue-card">
          <div class="section-heading">
            <div>
              <h3>继续上次工作</h3>
              <p>优先打开最近编辑的分析表或看板。</p>
            </div>
          </div>
          <template v-if="primaryWork">
            <div class="primary-work">
              <a-tag :color="primaryWork.type === 'analysis' ? 'blue' : 'green'">
                {{ workTypeLabel(primaryWork.type) }}
              </a-tag>
              <h2>{{ primaryWork.name }}</h2>
              <p>更新时间：{{ formatLocalDateTime(primaryWork.updatedAt) }}</p>
              <a-button type="primary" @click="go(primaryWork.path)">继续编辑</a-button>
            </div>
          </template>
          <a-empty
            v-else
            description="还没有最近工作。先接入数据源，再创建分析表和看板。"
          >
            <a-button type="primary" @click="go('/data-center?tab=sources')">接入数据源</a-button>
          </a-empty>
        </a-card>

        <a-card :bordered="false" class="workspace-card quick-card">
          <div class="section-heading">
            <div>
              <h3>快捷创建</h3>
              <p>按生产链路补齐下一步。</p>
            </div>
          </div>
          <div class="quick-actions">
            <button
              v-for="action in summary.quickActions"
              :key="action.key"
              class="quick-action"
              :class="{ 'quick-action--disabled': Boolean(action.disabledReason) }"
              type="button"
              @click="handleQuickAction(action)"
            >
              <span>{{ action.label }}</span>
              <small>{{ action.disabledReason || quickActionHint(action.key) }}</small>
            </button>
          </div>
        </a-card>

        <a-card :bordered="false" class="workspace-card">
          <div class="section-heading">
            <div>
              <h3>最近项目</h3>
              <p>最近更新的分析表和看板。</p>
            </div>
          </div>
          <a-list v-if="summary.recentWork.length" :data-source="summary.recentWork" item-layout="horizontal">
            <template #renderItem="{ item }">
              <a-list-item>
                <template #actions>
                  <a-button type="link" @click="go(item.path)">打开</a-button>
                </template>
                <a-list-item-meta
                  :title="item.name"
                  :description="`${workTypeLabel(item.type)} · ${formatLocalDateTime(item.updatedAt)}`"
                />
              </a-list-item>
            </template>
          </a-list>
          <a-empty v-else description="暂无最近项目。创建分析表或看板后会出现在这里。" />
        </a-card>

        <a-card :bordered="false" class="workspace-card">
          <div class="section-heading">
            <div>
              <h3>数据同步异常</h3>
              <p>失败或部分成功的同步需要先处理。</p>
            </div>
          </div>
          <a-list v-if="summary.dataAlerts.length" :data-source="summary.dataAlerts" item-layout="horizontal">
            <template #renderItem="{ item }">
              <a-list-item>
                <template #actions>
                  <a-button type="link" @click="go(item.path)">查看数据源</a-button>
                </template>
                <a-list-item-meta :title="item.sourceName" :description="item.message">
                  <template #avatar>
                    <a-tag :color="item.status === 'FAILED' ? 'red' : 'orange'">
                      {{ item.status === 'FAILED' ? '失败' : '部分成功' }}
                    </a-tag>
                  </template>
                </a-list-item-meta>
              </a-list-item>
            </template>
          </a-list>
          <a-empty v-else description="暂无数据同步异常。可以继续创建分析表或看板。" />
        </a-card>

        <a-card :bordered="false" class="workspace-card">
          <div class="section-heading">
            <div>
              <h3>待发布内容</h3>
              <p>草稿或待配置看板需要进入发布中心完成分发。</p>
            </div>
          </div>
          <a-list v-if="summary.pendingPublish.length" :data-source="summary.pendingPublish" item-layout="horizontal">
            <template #renderItem="{ item }">
              <a-list-item>
                <template #actions>
                  <a-button type="link" @click="go(item.path)">去发布</a-button>
                </template>
                <a-list-item-meta
                  :title="item.dashboardName"
                  description="完成目录、分类、受众和数据权限配置后发布到门户。"
                />
              </a-list-item>
            </template>
          </a-list>
          <a-empty v-else description="暂无待发布内容。新建看板后可在这里继续发布。" />
        </a-card>
      </div>
    </PageStatePanel>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { message } from 'ant-design-vue';
import { useAuthStore } from '@/stores/auth';
import PageHeader from './components/PageHeader.vue';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';
import { formatLocalDateTime } from '@/utils/fieldFormat';
import { getWorkspaceSummary, type WorkspaceSummary } from '@/services/workspace';

const router = useRouter();
const authStore = useAuthStore();
const loading = ref(true);
const loadError = ref<unknown>();
const summary = ref<WorkspaceSummary>({
  recentWork: [],
  dataAlerts: [],
  pendingPublish: [],
  quickActions: [],
});
let latestRequestId = 0;

const primaryWork = computed(() => summary.value.recentWork[0]);
const currentUserName = computed(() => authStore.currentUser?.username || '用户');
const pageState = computed(() => resolvePageState({
  pending: loading.value,
  authorized: Boolean(localStorage.getItem('accessToken')),
  error: loadError.value,
  itemCount: 1,
  emptyTitle: '暂无工作台内容',
  emptyDescription: '接入数据源后即可开始生产链路。',
}));

async function loadSummary() {
  const requestId = ++latestRequestId;
  loading.value = true;
  loadError.value = undefined;
  try {
    const result = await getWorkspaceSummary();
    if (requestId !== latestRequestId) return;
    summary.value = result;
  } catch (error: unknown) {
    if (requestId !== latestRequestId) return;
    loadError.value = error;
    message.error(error instanceof Error ? error.message : '加载工作台失败');
  } finally {
    if (requestId === latestRequestId) loading.value = false;
  }
}

function workTypeLabel(type: string) {
  return type === 'analysis' ? '分析表' : '看板';
}

function quickActionHint(key: string) {
  if (key === 'data-source') return '连接数据库或上传文件';
  if (key === 'analysis') return '基于数据集制作图表';
  return '用分析表组装可发布看板';
}

function go(path: string) {
  void router.push(path);
}

function handleQuickAction(action: WorkspaceSummary['quickActions'][number]) {
  if (action.disabledReason) {
    message.info(action.disabledReason);
    return;
  }
  go(action.path);
}

function handleLogin() {
  void router.push('/login');
}

onMounted(() => {
  void loadSummary();
});
</script>

<style scoped>
.workspace {
  margin: 0 auto;
  color: var(--product-text-primary);
}

.workspace-hero {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  align-items: start;
  min-height: 156px;
  overflow: hidden;
}

.workspace-hero h1 {
  margin: 36px 0 0;
  color: var(--product-text-primary);
  font-size: 30px;
  font-weight: 900;
  line-height: 1.25;
}

.workspace-hero p {
  margin: 12px 0 0;
  color: var(--product-hero-muted-text);
  font-size: 16px;
  font-weight: 650;
}

.workspace-hero__art {
  position: absolute;
  top: -18px;
  right: 0;
  width: 360px;
  filter: var(--product-hero-art-shadow);
  mix-blend-mode: multiply;
  mask-image: var(--product-hero-art-mask);
}

.workspace-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin: 8px 0 20px;
}

.workspace-kpis article {
  min-height: 96px;
  padding: 16px 18px;
  border: 1px solid var(--product-glass-border);
  border-radius: 20px;
  background: var(--product-glass-panel-background);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}

.workspace-kpis span,
.workspace-kpis small {
  color: var(--product-text-muted);
  font-size: 12px;
  font-weight: 760;
}

.workspace-kpis strong {
  display: block;
  margin: 6px 0 4px;
  color: var(--product-text-primary);
  font-size: 28px;
  font-weight: 900;
}

.workspace-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}

.workspace-card {
  min-height: 210px;
  border-radius: var(--product-glass-radius-panel);
}

.workspace-card :deep(.ant-list-item-meta-description) {
  color: var(--product-text-secondary) !important;
}

.continue-card {
  grid-row: span 2;
}

.section-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.section-heading h3 {
  margin: 0 0 4px;
  color: var(--product-text-primary);
  font-size: 20px;
  font-weight: 900;
}

.section-heading p,
.primary-work p {
  margin: 0;
  color: var(--product-text-secondary);
  font-size: 13px;
}

.primary-work {
  min-height: 220px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 12px;
}

.primary-work h2 {
  margin: 0;
  color: var(--product-text-primary);
  font-size: 24px;
  font-weight: 900;
}

.quick-actions {
  display: grid;
  gap: 10px;
}

.quick-action {
  width: 100%;
  padding: 14px 16px;
  border: 1px solid var(--product-glass-border);
  border-radius: 17px;
  background: var(--product-glass-control-background);
  color: var(--product-text-primary);
  cursor: pointer;
  text-align: left;
  transition: border-color 0.15s, background 0.15s, box-shadow 0.15s;
}

.quick-action:hover {
  border-color: var(--product-color-primary);
  background: var(--product-glass-accent);
  box-shadow: inset 0 0 0 1px var(--product-glass-border);
}

.quick-action span {
  display: block;
  font-weight: 860;
}

.quick-action small {
  display: block;
  margin-top: 4px;
  color: var(--product-text-secondary);
}

.quick-action--disabled {
  cursor: not-allowed;
  background: var(--product-glass-panel-background);
}

@media (max-width: 900px) {
  .workspace-grid {
    grid-template-columns: 1fr;
  }

  .continue-card {
    grid-row: auto;
  }
}
</style>
