<template>
  <a-modal
    :open="open"
    :footer="null"
    :closable="false"
    :width="'calc(100vw - 48px)'"
    wrap-class-name="dashboard-template-preview-modal"
    @cancel="closePreview"
  >
    <div class="template-preview" :style="pageTokenStyle">
      <header class="template-preview__header">
        <div class="template-preview__identity">
          <span>{{ industryLabel }}</span>
          <h2>{{ template?.name || '模板预览' }}</h2>
        </div>
        <div class="template-preview__commands">
          <a-button type="primary" :disabled="!template || Boolean(previewError)" @click="useTemplate">
            <template #icon><CheckOutlined /></template>
            使用模板
          </a-button>
          <a-tooltip title="关闭预览">
            <a-button class="template-preview__icon-button" aria-label="关闭预览" @click="closePreview">
              <CloseOutlined />
            </a-button>
          </a-tooltip>
        </div>
      </header>

      <div class="template-preview__toolbar">
        <div class="preview-page-tabs" role="tablist" aria-label="模板分页">
          <a-button
            v-for="page in previewConfig?.pages || []"
            :key="page.id"
            size="small"
            :type="page.id === currentPageId ? 'primary' : 'default'"
            role="tab"
            :aria-selected="page.id === currentPageId"
            @click="currentPageId = page.id"
          >
            {{ page.name }}
          </a-button>
        </div>

        <div class="template-preview__navigation">
          <a-tooltip title="上一页">
            <a-button
              class="template-preview__icon-button"
              size="small"
              aria-label="上一页"
              :disabled="currentPageIndex <= 0"
              @click="switchToPreviousPage"
            >
              <LeftOutlined />
            </a-button>
          </a-tooltip>
          <a-segmented v-model:value="scaleMode" :options="scaleOptions" size="small" />
          <a-tooltip title="下一页">
            <a-button
              class="template-preview__icon-button"
              size="small"
              aria-label="下一页"
              :disabled="currentPageIndex < 0 || currentPageIndex >= (previewConfig?.pages.length || 1) - 1"
              @click="switchToNextPage"
            >
              <RightOutlined />
            </a-button>
          </a-tooltip>
          <span class="template-preview__page-count">
            {{ Math.max(0, currentPageIndex + 1) }}/{{ previewConfig?.pages.length || 0 }}
          </span>
        </div>
      </div>

      <div
        ref="viewportRef"
        class="template-preview__viewport"
        :class="{
          'template-preview__viewport--fit': scaleMode === 'fit',
          'template-preview__viewport--original': scaleMode === 'original',
        }"
        :data-scale-mode="scaleMode"
      >
        <a-result
          v-if="previewError"
          status="error"
          title="模板预览不可用"
          :sub-title="previewError"
        >
          <template #extra>
            <a-button @click="startPreview">重试</a-button>
          </template>
        </a-result>
        <div
          v-else-if="previewConfig"
          class="template-preview__canvas-stage"
          data-template-preview-ready="true"
          :data-template-id="template?.id"
          :data-template-page-id="currentPageId"
        >
          <DashboardCanvasRenderer
            :components="currentPageComponents"
            :canvas-style="previewConfig.canvasStyle"
            :theme-runtime="pageThemeRuntime"
            :scale="previewScale"
            layout-mode="canvas"
            :refreshing-component-ids="refreshingComponentIds"
            readonly
          />
        </div>
        <a-spin v-else size="large" tip="正在准备模板预览" />
      </div>
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { CheckOutlined, CloseOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons-vue';
import type { DashboardTemplateDefinition, DashboardTemplateDemoFixture } from '@sanqingqi/schemas';
import type { CanvasStyle, DashboardPage, EditorComponent } from '@/types/dashboard-center';
import { useDashboardEditorStore } from '@/stores/dashboardEditor';
import {
  applyTemplatePreviewFilters,
  getDashboardTemplateDemoFixture,
  instantiateDashboardTemplatePreview,
} from '@shared/dashboard-templates';
import { dashboardFilterValueKey } from '@shared/dashboardFilterLinkage';
import {
  affectedRuntimeComponentIds,
  buildDashboardRuntimePayload,
  type DashboardRuntimeChange,
} from '@shared/dashboardRuntime';
import { resolveDashboardThemeRuntime } from '@shared/dashboardThemes';
import DashboardCanvasRenderer from '../DashboardCanvasRenderer.vue';

type PreviewConfig = {
  canvasStyle: CanvasStyle;
  pages: DashboardPage[];
  currentPageId?: string;
  components: EditorComponent[];
};

const props = defineProps<{
  open: boolean;
  template?: DashboardTemplateDefinition;
}>();

const emit = defineEmits<{
  close: [];
  use: [template: DashboardTemplateDefinition];
}>();

const store = useDashboardEditorStore();
const previewConfig = ref<PreviewConfig>();
const currentPageId = ref('');
const scaleMode = ref<'fit' | 'original'>('fit');
const viewportRef = ref<HTMLElement | null>(null);
const viewportSize = ref({ width: 1280, height: 720 });
const previewError = ref('');
const refreshingComponentIds = ref(new Set<string>());
const scaleOptions = [
  { label: '适应', value: 'fit' },
  { label: '原始比例', value: 'original' },
];

let storeSnapshot: Record<string, unknown> | null = null;
let baseFixture: DashboardTemplateDemoFixture | null = null;
let previewSessionActive = false;
let viewportResizeObserver: ResizeObserver | null = null;

const industryLabels = {
  ecommerce: '电子商务',
  'company-management': '公司管理',
  media: '媒体行业',
} as const;

const industryLabel = computed(() => props.template ? industryLabels[props.template.industry] : '模板市场');
const currentPageIndex = computed(() => (
  previewConfig.value?.pages.findIndex((page) => page.id === currentPageId.value) ?? -1
));
const currentPageComponents = computed(() => (
  previewConfig.value?.components.filter((component) => component.pageId === currentPageId.value) || []
));
const fitScale = computed(() => {
  const canvas = previewConfig.value?.canvasStyle;
  if (!canvas) return 1;
  const availableWidth = Math.max(320, viewportSize.value.width - 32);
  const availableHeight = Math.max(240, viewportSize.value.height - 32);
  return Math.min(1, availableWidth / canvas.width, availableHeight / canvas.height);
});
const previewScale = computed(() => scaleMode.value === 'original' ? 1 : fitScale.value);
const pageThemeRuntime = computed(() => resolveDashboardThemeRuntime({
  layoutMode: previewConfig.value?.canvasStyle.layoutMode === 'business' ? 'business' : 'commandScreen',
  themeId: previewConfig.value?.canvasStyle.themeId || props.template?.themeId,
  dashboardOverrides: previewConfig.value?.canvasStyle.dashboardVisualOverrides,
}));
const pageRenderTokens = computed(() => pageThemeRuntime.value.tokens);
const pageTokenStyle = computed(() => ({
  '--dashboard-page-active-surface': pageRenderTokens.value.state.selectedSurface,
  '--dashboard-page-inactive-surface': pageRenderTokens.value.surface.component,
  '--dashboard-page-active-text': pageRenderTokens.value.state.accent,
  '--dashboard-page-inactive-text': pageRenderTokens.value.text.secondary,
  '--dashboard-page-border': pageRenderTokens.value.border.subtle,
}));

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function resetStoreForPreview() {
  store.resetEditor();
  store.filterValues = {};
  store.clearDashboardInteractions();
  store.dashboardId = '';
}

function restoreEditorStore() {
  if (!storeSnapshot) return;
  previewSessionActive = false;
  resetStoreForPreview();
  store.$patch(cloneValue(storeSnapshot) as any);
  storeSnapshot = null;
  baseFixture = null;
  previewConfig.value = undefined;
  currentPageId.value = '';
}

function syncStoreConfig(config: PreviewConfig) {
  store.loadConfig(config.components, config.canvasStyle, config.pages, currentPageId.value, {
    recordSnapshot: false,
    preserveInteractions: true,
    resetBaseline: false,
  });
  store.dashboardId = '';
  store.dashboardName = props.template?.name || '模板预览';
  store.editMode = 'preview';
}

async function startPreview() {
  if (!props.open || !props.template) return;
  previewError.value = '';
  try {
    if (!storeSnapshot) storeSnapshot = cloneValue(store.$state as unknown as Record<string, unknown>);
    resetStoreForPreview();
    const fixture = getDashboardTemplateDemoFixture(props.template.demoFixtureId);
    if (!fixture) throw new Error('模板演示数据不存在');
    baseFixture = cloneValue(fixture);
    const instantiated = instantiateDashboardTemplatePreview(props.template, baseFixture);
    const config: PreviewConfig = {
      canvasStyle: instantiated.canvasStyle as CanvasStyle,
      pages: instantiated.pages as DashboardPage[],
      currentPageId: instantiated.currentPageId,
      components: instantiated.components as unknown as EditorComponent[],
    };
    previewConfig.value = config;
    currentPageId.value = config.currentPageId || config.pages[0]?.id || '';
    syncStoreConfig(config);
    previewSessionActive = true;
    scaleMode.value = 'fit';
    await nextTick();
    measureViewport();
  } catch (error) {
    previewSessionActive = false;
    previewError.value = error instanceof Error ? error.message : '模板预览初始化失败';
  }
}

function runtimeInput() {
  return {
    components: (previewConfig.value?.components || []) as any[],
    currentPageId: currentPageId.value,
    filterValues: store.filterValues,
    chartSelections: store.chartSelections,
    drillStates: store.drillStates,
  };
}

function filterChangesForValueKeys(valueKeys: string[]): DashboardRuntimeChange[] {
  const changedKeys = new Set(valueKeys);
  return currentPageComponents.value
    .filter((component) => component.innerType === 'filter')
    .filter((component) => changedKeys.has(dashboardFilterValueKey(component as any)))
    .map((component) => ({ kind: 'filter', componentId: component.id }));
}

function changedRecordKeys(nextJson: string, previousJson: string) {
  const next = JSON.parse(nextJson || '{}') as Record<string, unknown>;
  const previous = JSON.parse(previousJson || '{}') as Record<string, unknown>;
  return [...new Set([...Object.keys(next), ...Object.keys(previous)])]
    .filter((key) => JSON.stringify(next[key]) !== JSON.stringify(previous[key]));
}

function applyPreviewFilterChanges(changes: DashboardRuntimeChange[]) {
  const config = previewConfig.value;
  if (!previewSessionActive || !config || !baseFixture || changes.length === 0) return;
  const componentIds = new Set<string>();
  for (const change of changes) {
    affectedRuntimeComponentIds({ ...runtimeInput(), change })
      .forEach((componentId) => componentIds.add(componentId));
  }
  if (componentIds.size === 0) return;
  const payload = buildDashboardRuntimePayload(runtimeInput());
  const filteredFixture = applyTemplatePreviewFilters(baseFixture, {
    ...payload,
    componentIds: [...componentIds],
  });
  const nextComponents = config.components.map((component) => (
    componentIds.has(component.id)
      ? { ...component, previewData: filteredFixture.componentResults[component.id] || component.previewData }
      : component
  ));
  const nextConfig = { ...config, components: nextComponents };
  previewConfig.value = nextConfig;
  syncStoreConfig(nextConfig);
}

function switchToPreviousPage() {
  if (currentPageIndex.value > 0 && previewConfig.value) {
    currentPageId.value = previewConfig.value.pages[currentPageIndex.value - 1].id;
  }
}

function switchToNextPage() {
  if (!previewConfig.value) return;
  const nextIndex = currentPageIndex.value + 1;
  if (nextIndex < previewConfig.value.pages.length) currentPageId.value = previewConfig.value.pages[nextIndex].id;
}

function measureViewport() {
  const viewport = viewportRef.value;
  if (!viewport) return;
  viewportSize.value = { width: viewport.clientWidth, height: viewport.clientHeight };
}

function closePreview() {
  restoreEditorStore();
  emit('close');
}

function useTemplate() {
  if (!props.template) return;
  const template = props.template;
  restoreEditorStore();
  emit('use', template);
}

watch(
  () => [props.open, props.template?.id] as const,
  ([open]) => {
    if (open) startPreview();
    else restoreEditorStore();
  },
  { immediate: true },
);

watch(
  () => JSON.stringify(store.filterValues),
  (next, previous) => {
    if (!previewSessionActive) return;
    applyPreviewFilterChanges(filterChangesForValueKeys(changedRecordKeys(next, previous)));
  },
);

watch(currentPageId, (pageId, previousPageId) => {
  store.currentPageId = pageId;
  if (!previewSessionActive || !previousPageId || pageId === previousPageId) return;
  applyPreviewFilterChanges([{ kind: 'page', componentId: pageId }]);
});

watch(viewportRef, (viewport) => {
  viewportResizeObserver?.disconnect();
  viewportResizeObserver = null;
  if (!viewport) return;
  measureViewport();
  if (typeof ResizeObserver !== 'undefined') {
    viewportResizeObserver = new ResizeObserver(measureViewport);
    viewportResizeObserver.observe(viewport);
  }
});

onBeforeUnmount(() => {
  viewportResizeObserver?.disconnect();
  viewportResizeObserver = null;
  restoreEditorStore();
});
</script>

<style scoped>
.template-preview {
  display: grid;
  grid-template-rows: 58px 48px minmax(0, 1fr);
  height: calc(100dvh - 82px);
  min-height: 560px;
  overflow: hidden;
  background: var(--product-glass-panel-background);
  color: #203740;
}

.template-preview__header,
.template-preview__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 0 16px;
  border-bottom: 1px solid var(--product-glass-border);
  background: var(--product-glass-control-background);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}

.template-preview__identity { min-width: 0; }
.template-preview__identity span { color: #66808a; font-size: 11px; line-height: 16px; }
.template-preview__identity h2 {
  margin: 0;
  overflow: hidden;
  color: #19333c;
  font-size: 17px;
  font-weight: 650;
  line-height: 24px;
  letter-spacing: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.template-preview__commands,
.template-preview__navigation,
.preview-page-tabs {
  display: flex;
  align-items: center;
  gap: 8px;
}

.preview-page-tabs {
  min-width: 0;
  overflow-x: auto;
}

.preview-page-tabs :deep(.ant-btn-default) { background: var(--dashboard-page-inactive-surface); color: var(--dashboard-page-inactive-text); border-color: var(--dashboard-page-border); }
.preview-page-tabs :deep(.ant-btn-primary) { background: var(--dashboard-page-active-surface); color: var(--dashboard-page-active-text); border-color: var(--dashboard-page-active-text); }
.template-preview__icon-button { width: 32px; padding: 0; }
.template-preview__icon-button:focus-visible { outline: 2px solid #13a8a8; outline-offset: 2px; }
.template-preview__page-count { color: var(--dashboard-page-inactive-text); font-size: 12px; white-space: nowrap; }

.template-preview__viewport {
  display: flex;
  min-width: 0;
  min-height: 0;
  padding: 16px;
  background: var(--product-glass-control-background);
}

.template-preview__viewport--fit {
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.template-preview__viewport--original {
  align-items: flex-start;
  justify-content: flex-start;
  overflow: auto;
}

.template-preview__canvas-stage {
  flex: none;
  min-width: 0;
}

:global(.dashboard-template-preview-modal .ant-modal) {
  top: 24px;
  max-width: 1560px;
  padding-bottom: 0;
}

:global(.dashboard-template-preview-modal .ant-modal-content) {
  overflow: hidden;
  padding: 0;
  border: 1px solid var(--product-glass-border);
  border-radius: 6px;
  background: var(--product-glass-overlay-background);
  box-shadow: var(--product-glass-shadow-panel);
  backdrop-filter: blur(18px) saturate(140%);
  -webkit-backdrop-filter: blur(18px) saturate(140%);
}

@media (max-width: 720px) {
  .template-preview { grid-template-rows: auto auto minmax(0, 1fr); min-height: 620px; }
  .template-preview__header,
  .template-preview__toolbar { align-items: stretch; flex-direction: column; padding: 10px 12px; }
  .template-preview__commands { justify-content: space-between; }
  .template-preview__navigation { justify-content: space-between; }
}
</style>
