<template>
  <div class="dashboards-view">
    <PageHeader :title="dashboardPageTitle" :description="dashboardPageDescription" />

    <a-tabs class="dashboard-view-tabs" :active-key="activeView" @change="changeView">
      <a-tab-pane key="mine" tab="我的看板">
        <a-alert
          v-if="undoState"
          class="template-undo-alert"
          type="success"
          show-icon
          closable
          :message="`已将模板应用到“${undoState.dashboardName}”`"
          :description="`可按快照 ${undoState.snapshotVersionId} 撤销本次替换。`"
          @close="undoState = null"
        >
          <template #action>
            <a-button size="small" :loading="undoLoading" @click="handleUndoTemplateApplication">撤销替换</a-button>
          </template>
        </a-alert>

        <a-card :bordered="false">
          <div class="toolbar product-filter-bar">
            <a-input-search
              v-model:value="searchKeyword"
              placeholder="搜索看板名称/编码/描述"
              style="width: 300px"
              @search="handleSearch"
            />
            <a-button type="primary" @click="showAddModal">
              <template #icon><PlusOutlined /></template>
              新建看板
            </a-button>
          </div>

          <PageStatePanel
            :state="pageState"
            @action="handleEmptyAction"
            @retry="retryPage"
            @login="handleLogin"
          >
            <a-table
              class="product-table"
              :data-source="dashboardList"
              :columns="columns"
              :pagination="pagination"
              row-key="dashboardId"
              @change="handleTableChange"
            >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'status'">
                <a-tag :color="dashboardStatusMeta(record.status).color">
                  {{ dashboardStatusMeta(record.status).label }}
                </a-tag>
              </template>
              <template v-if="column.key === 'allowExport'">
                {{ record.allowExport ? '是' : '否' }}
              </template>
              <template v-if="column.key === 'createdAt'">
                {{ formatLocalDateTime(record.createdAt) }}
              </template>
              <template v-if="column.key === 'action'">
                <a-space>
                  <a-button type="link" size="small" @click="handleEdit(record)">编辑</a-button>
                  <a-button type="link" size="small" @click="handlePreview(record)">预览</a-button>
                  <a-dropdown :trigger="['click']">
                    <a-tooltip title="更多操作">
                      <a-button type="text" size="small" class="row-more-button" aria-label="更多操作">
                        <EllipsisOutlined />
                      </a-button>
                    </a-tooltip>
                    <template #overlay>
                      <a-menu @click="handleRowMenuClick(String($event.key), record)">
                        <a-menu-item key="apply-template"><AppstoreAddOutlined />应用模板</a-menu-item>
                        <a-menu-item key="theme"><BgColorsOutlined />主题设置</a-menu-item>
                        <a-menu-item key="copy"><CopyOutlined />复制</a-menu-item>
                        <a-menu-divider />
                        <a-menu-item key="delete" danger><DeleteOutlined />删除</a-menu-item>
                      </a-menu>
                    </template>
                  </a-dropdown>
                </a-space>
              </template>
            </template>
            </a-table>
          </PageStatePanel>
        </a-card>
      </a-tab-pane>

      <a-tab-pane key="market" tab="模板市场">
        <a-alert
          v-if="replaceTarget"
          class="replace-target-alert"
          type="info"
          show-icon
          closable
          :message="`正在为“${replaceTarget.dashboardName}”选择替换模板`"
          description="选择任一模板的“使用模板”后，将以替换模式打开字段映射。"
          @close="clearReplaceTarget"
        />
        <DashboardTemplateMarket @use="handleUseTemplate" />
      </a-tab-pane>
    </a-tabs>

    <a-modal
      v-model:open="modalVisible"
      title="新建看板"
      :confirm-loading="modalLoading"
      @ok="handleModalOk"
      @cancel="handleModalCancel"
    >
      <a-form :model="formState" :rules="formRules" layout="vertical" ref="formRef">
        <a-form-item label="看板编码" name="dashboardCode">
          <a-input v-model:value="formState.dashboardCode" placeholder="请输入看板编码" />
        </a-form-item>
        <a-form-item label="看板名称" name="dashboardName">
          <a-input v-model:value="formState.dashboardName" placeholder="请输入看板名称" />
        </a-form-item>
        <a-form-item label="描述">
          <a-textarea v-model:value="formState.description" placeholder="请输入看板描述" :rows="3" />
        </a-form-item>
      </a-form>
    </a-modal>
    <DashboardThemeDrawer :open="themeDrawerOpen" :selected-theme-id="selectedThemeId" :layout-mode="themedDashboardLayoutMode" @trial="selectedThemeId = $event" @apply="applyListTheme" @cancel="themeDrawerOpen = false" />
    <DashboardTemplateApplyWizard
      :open="wizardOpen"
      :template="selectedTemplate"
      :mode="wizardMode"
      :target-dashboard="replaceTarget || undefined"
      @close="handleWizardClose"
      @apply="handleWizardApply"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, reactive, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  AppstoreAddOutlined,
  BgColorsOutlined,
  CopyOutlined,
  DeleteOutlined,
  EllipsisOutlined,
  PlusOutlined,
} from '@ant-design/icons-vue';
import { message, Modal } from 'ant-design-vue';
import type { DashboardTemplateDefinition, DashboardTemplateMapping } from '@sanqingqi/schemas';
import type { DashboardSummary } from '@/types/dashboard-center';
import {
  listDashboards,
  createDashboard,
  getDashboard,
  deleteDashboard,
  getDashboardConfig,
  getDashboardRevisions,
  getDashboardVersions,
  saveDashboardConfig,
  saveDashboardVersion,
} from '@/services/dashboardCenter';
import { applyDashboardTheme, resolveDashboardThemeRuntime } from '@shared/dashboardThemes';
import {
  normalizeDashboardCanvasStyleForLayout,
  resolveDashboardLayoutMode,
} from '@shared/dashboardPreviewLayout';
import PageStatePanel from '@shared/components/PageStatePanel.vue';
import { resolvePageState } from '@shared/pageState';
import DashboardThemeDrawer from './DashboardThemeDrawer.vue';
import DashboardTemplateMarket from './template-market/DashboardTemplateMarket.vue';
import DashboardTemplateApplyWizard from './template-market/DashboardTemplateApplyWizard.vue';
import {
  applyTemplateToNewDashboard,
  replaceDashboardWithTemplate,
  undoTemplateApplication,
  type NewDashboardRetryState,
} from './template-market/templateApplication';
import { formatLocalDateTime } from '@/utils/fieldFormat';
import PageHeader from '../components/PageHeader.vue';

const route = useRoute();
const router = useRouter();
const loading = ref(true);
const searchKeyword = ref('');
const appliedSearchKeyword = ref('');
const themeDrawerOpen = ref(false);
const selectedThemeId = ref('clean-light');
const themedDashboardLayoutMode = ref<'commandScreen' | 'business'>('business');
const themedDashboardId = ref('');
const themedDashboardConfig = ref<any>(null);
const wizardOpen = ref(false);
const wizardMode = ref<'create' | 'replace'>('create');
const selectedTemplate = ref<DashboardTemplateDefinition>();
const replaceTarget = ref<DashboardSummary | null>(null);
const applicationLoading = ref(false);
const newDashboardRetryState = ref<NewDashboardRetryState>();
const undoLoading = ref(false);
const undoState = ref<{
  dashboardId: string;
  dashboardName: string;
  snapshotVersionId: string;
} | null>(null);

const activeView = computed<'mine' | 'market'>(() => (
  route.query.view === 'market' ? 'market' : 'mine'
));
const dashboardPageTitle = computed(() => (
  activeView.value === 'market' ? '模板市场' : '看板'
));
const dashboardPageDescription = computed(() => (
  activeView.value === 'market'
    ? '选择模板后映射业务字段，快速生成或替换看板。'
    : '管理所有看板，支持新建、编辑、预览和发布。'
));

const dashboardList = ref<DashboardSummary[]>([]);
const listError = ref<unknown>();
const pageState = computed(() => {
  const hasActiveQuery = appliedSearchKeyword.value.length > 0;
  return resolvePageState({
    pending: loading.value,
    authorized: Boolean(localStorage.getItem('accessToken')),
    error: listError.value,
    itemCount: pagination.total,
    hasActiveQuery,
    emptyTitle: hasActiveQuery ? '未找到匹配的看板' : '暂无看板',
    emptyDescription: hasActiveQuery ? '请调整搜索关键词后重试' : '新建看板后即可开始编辑和发布',
    emptyActionLabel: hasActiveQuery ? '清除搜索' : '新建看板',
  });
});
const pagination = reactive({
  current: 1,
  pageSize: 20,
  total: 0,
  showSizeChanger: true,
  showTotal: (total: number) => '共 ' + total + ' 条',
});
let latestRequestId = 0;

const columns = [
  { title: '看板编码', dataIndex: 'dashboardCode', key: 'dashboardCode' },
  { title: '看板名称', dataIndex: 'dashboardName', key: 'dashboardName' },
  { title: '状态', dataIndex: 'status', key: 'status' },
  { title: '版本号', dataIndex: 'currentVersionNo', key: 'currentVersionNo' },
  { title: '允许导出', dataIndex: 'allowExport', key: 'allowExport' },
  { title: '创建时间', dataIndex: 'createdAt', key: 'createdAt' },
  { title: '操作', key: 'action' },
];

type WizardApplicationPayload = {
  template: DashboardTemplateDefinition;
  mode: 'create' | 'replace';
  targetDashboard?: Pick<DashboardSummary, 'dashboardId' | 'dashboardCode' | 'dashboardName'>;
  mapping: DashboardTemplateMapping;
  removedOptionalComponentIds: string[];
};

function changeView(view: string) {
  const nextView = view === 'market' ? 'market' : 'mine';
  return router.push({
    path: route.path,
    query: { ...route.query, view: nextView },
  });
}

function clearReplaceTarget() {
  replaceTarget.value = null;
  if (wizardMode.value === 'replace') wizardMode.value = 'create';
}

function handleUseTemplate(template: DashboardTemplateDefinition) {
  selectedTemplate.value = template;
  wizardMode.value = replaceTarget.value ? 'replace' : 'create';
  newDashboardRetryState.value = undefined;
  wizardOpen.value = true;
}

function handleApplyTemplateToRow(record: DashboardSummary) {
  replaceTarget.value = record;
  selectedTemplate.value = undefined;
  wizardMode.value = 'replace';
  newDashboardRetryState.value = undefined;
  changeView('market');
}

function handleWizardClose() {
  wizardOpen.value = false;
  selectedTemplate.value = undefined;
  replaceTarget.value = null;
  newDashboardRetryState.value = undefined;
}

function templateDashboardCode(template: DashboardTemplateDefinition) {
  const prefix = template.id.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase().slice(0, 32) || 'TEMPLATE';
  return `${prefix}_${Date.now().toString(36).toUpperCase()}`;
}

async function handleWizardApply(payload: WizardApplicationPayload) {
  if (applicationLoading.value) return;
  applicationLoading.value = true;
  try {
    if (payload.mode === 'create') {
      const result = await applyTemplateToNewDashboard({
        template: payload.template,
        mapping: payload.mapping,
        dashboard: {
          dashboardCode: templateDashboardCode(payload.template),
          dashboardName: payload.template.name,
          description: payload.template.description,
        },
        retryState: newDashboardRetryState.value,
      }, {
        createDashboard,
        getDashboardRevisions,
        saveDashboardConfig,
      });
      if (result.status === 'success') {
        const dashboardId = result.dashboardId;
        handleWizardClose();
        message.success('模板看板已创建');
        await router.push(`/dashboard-center/dashboards/${dashboardId}/editor`);
        return;
      }
      if ('retryState' in result) newDashboardRetryState.value = result.retryState;
      if (result.status === 'invalid-config') {
        message.error(`字段映射未通过：${result.diagnostics.join('；')}`);
      } else if (result.status === 'conflict') {
        message.error('看板配置已被其他操作修改，请刷新后重试');
      } else {
        message.error(`模板应用失败：${result.message}`);
      }
      return;
    }

    const target = payload.targetDashboard || replaceTarget.value;
    if (!target) {
      message.error('字段映射未通过：替换目标看板缺失');
      return;
    }
    const result = await replaceDashboardWithTemplate({
      dashboardId: target.dashboardId,
      template: payload.template,
      mapping: payload.mapping,
    }, {
      getDashboardConfig,
      getDashboardRevisions,
      saveDashboardVersion,
      saveDashboardConfig,
    });
    if (result.status === 'success') {
      undoState.value = {
        dashboardId: target.dashboardId,
        dashboardName: target.dashboardName,
        snapshotVersionId: result.snapshotVersionId,
      };
      wizardOpen.value = false;
      selectedTemplate.value = undefined;
      replaceTarget.value = null;
      message.success('模板已应用，可在列表顶部撤销');
      await fetchData();
      await changeView('mine');
      return;
    }
    if (result.status === 'invalid-config') {
      message.error(`字段映射未通过：${result.diagnostics.join('；')}`);
    } else if (result.status === 'conflict') {
      message.error('看板配置已被其他操作修改，未覆盖现有内容');
    } else {
      message.error(`模板应用失败：${result.message}`);
    }
  } catch (error) {
    message.error(`模板应用失败：${error instanceof Error ? error.message : '未知错误'}`);
  } finally {
    applicationLoading.value = false;
  }
}

async function handleUndoTemplateApplication() {
  const state = undoState.value;
  if (!state || undoLoading.value) return;
  undoLoading.value = true;
  try {
    const result = await undoTemplateApplication({
      dashboardId: state.dashboardId,
      snapshotVersionId: state.snapshotVersionId,
    }, {
      getDashboardVersions,
      getDashboardRevisions,
      saveDashboardConfig,
    });
    if (result.status === 'success') {
      undoState.value = null;
      await fetchData();
      Modal.confirm({
        title: '模板替换已撤销',
        content: '旧配置已恢复。是否打开预览核查？',
        okText: '打开预览',
        cancelText: '留在列表',
        onOk: () => router.push(`/dashboard-center/dashboards/${state.dashboardId}/preview`),
      });
    } else if (result.status === 'conflict') {
      message.error('看板配置已被其他操作修改，撤销未覆盖最新内容');
    } else {
      message.error(`撤销模板应用失败：${result.message}`);
    }
  } finally {
    undoLoading.value = false;
  }
}

function handleRowMenuClick(key: string, record: DashboardSummary) {
  if (key === 'apply-template') handleApplyTemplateToRow(record);
  else if (key === 'theme') handleThemeSetting(record);
  else if (key === 'copy') handleCopy(record);
  else if (key === 'delete') {
    Modal.confirm({
      title: `确定删除“${record.dashboardName}”？`,
      content: '删除后无法恢复。',
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: () => handleDelete(record),
    });
  }
}

const modalVisible = ref(false);
const modalLoading = ref(false);
const formRef = ref();

interface FormState {
  dashboardCode: string;
  dashboardName: string;
  description: string;
}

const formState = reactive<FormState>({
  dashboardCode: '',
  dashboardName: '',
  description: '',
});

const formRules = {
  dashboardCode: [{ required: true, message: '请输入编码', trigger: 'blur' }],
  dashboardName: [{ required: true, message: '请输入名称', trigger: 'blur' }],
};

async function fetchData() {
  const requestId = ++latestRequestId;
  loading.value = true;
  listError.value = undefined;
  try {
    const result = await listDashboards(appliedSearchKeyword.value || undefined, undefined, undefined, pagination.current, pagination.pageSize);
    if (requestId !== latestRequestId) return;
    dashboardList.value = result.list;
    pagination.total = result.total;
  } catch (error: any) {
    if (requestId !== latestRequestId) return;
    listError.value = error;
    message.error(error?.message || '加载看板列表失败');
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
  showAddModal();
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

function showAddModal() {
  formState.dashboardCode = '';
  formState.dashboardName = '';
  formState.description = '';
  modalVisible.value = true;
}

async function handleModalOk() {
  try {
    await formRef.value?.validate();
    modalLoading.value = true;
    await createDashboard(formState);
    message.success('操作成功');
    modalVisible.value = false;
    fetchData();
  } catch (error: any) {
    if (error && (error as Record<string, unknown>).errorFields) return;
    message.error(error?.message || '创建看板失败');
  } finally {
    modalLoading.value = false;
  }
}

function handleModalCancel() {
  modalVisible.value = false;
}

function dashboardStatusMeta(status?: string) {
  const normalized = String(status || '').toLowerCase();
  if (normalized === 'published') return { label: '已发布', color: 'green' };
  if (normalized === 'draft') return { label: '草稿', color: 'default' };
  if (normalized === 'pending') return { label: '待发布', color: 'blue' };
  if (normalized === 'offline') return { label: '已下线', color: 'orange' };
  if (normalized === 'archived') return { label: '已归档', color: 'orange' };
  return { label: status || '未知', color: 'default' };
}

function handleEdit(record: DashboardSummary) {
  router.push('/dashboard-center/dashboards/' + record.dashboardId + '/editor');
}

function handlePreview(record: DashboardSummary) {
  router.push('/dashboard-center/dashboards/' + record.dashboardId + '/preview');
}

async function handleThemeSetting(record: DashboardSummary) {
  try {
    const config = await getDashboardConfig(record.dashboardId);
    const normalizedCanvasStyle = normalizeDashboardCanvasStyleForLayout(config.canvasStyle || {});
    themedDashboardId.value = record.dashboardId;
    themedDashboardConfig.value = {
      ...config,
      canvasStyle: normalizedCanvasStyle,
    };
    themedDashboardLayoutMode.value = resolveDashboardLayoutMode({
      layoutMode: normalizedCanvasStyle.layoutMode,
    });
    selectedThemeId.value = resolveDashboardThemeRuntime({
      layoutMode: themedDashboardLayoutMode.value,
      themeId: normalizedCanvasStyle.themeId,
    }).id;
    themeDrawerOpen.value = true;
  } catch (error: any) { message.error(error?.message || '加载主题配置失败'); }
}

async function applyListTheme() {
  if (!themedDashboardId.value || !themedDashboardConfig.value) return;
  try {
    await saveDashboardConfig(themedDashboardId.value, applyDashboardTheme(themedDashboardConfig.value, selectedThemeId.value) as any);
    themeDrawerOpen.value = false;
    message.success('主题已应用');
  } catch (error: any) { message.error(error?.message || '应用主题失败'); }
}

async function handleCopy(record: DashboardSummary) {
  try {
    const detail = await getDashboard(record.dashboardId);
    await createDashboard({
      dashboardCode: record.dashboardCode + '_copy',
      dashboardName: record.dashboardName + ' (副本)',
      datasetId: detail.datasetId || undefined,
      description: detail.description ?? undefined,
      allowExport: detail.allowExport,
      allowDetailView: detail.allowDetailView,
    });
    message.success('操作成功');
    fetchData();
  } catch (error: any) {
    message.error(error?.message || '复制看板失败');
  }
}

async function handleDelete(record: DashboardSummary) {
  try {
    await deleteDashboard(record.dashboardId);
    message.success('操作成功');
    fetchData();
  } catch (error: any) {
    message.error(error?.message || '删除看板失败');
  }
}

onMounted(() => {
  fetchData();
});
</script>

<style scoped>
.dashboard-view-tabs { min-width: 0; }
.dashboard-view-tabs :deep(.ant-tabs-nav) { margin-bottom: 14px; }
.dashboard-view-tabs :deep(.ant-tabs-tab) { padding: 10px 2px; font-weight: 600; }
.dashboard-view-tabs :deep(.ant-tabs-tab-active .ant-tabs-tab-btn) { color: var(--product-color-primary); }
.dashboard-view-tabs :deep(.ant-tabs-ink-bar) { background: var(--product-color-primary); }
.template-undo-alert,
.replace-target-alert { margin-bottom: 14px; }
.toolbar {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}
.row-more-button { width: 30px; padding: 0; }
.row-more-button:focus-visible { outline: 2px solid var(--product-focus-ring); outline-offset: 2px; }

@media (max-width: 720px) {
  .toolbar { align-items: stretch; flex-direction: column; }
  .toolbar :deep(.ant-input-group-wrapper) { width: 100% !important; }
}
</style>

