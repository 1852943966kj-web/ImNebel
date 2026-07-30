<template>
  <div class="dashboard-preview" :style="previewTokenStyle">
    <div class="preview-toolbar">
      <div class="preview-title">
        <a-button type="text" @click="() => router.push('/dashboard-center/dashboards')">
          <ArrowLeftOutlined /> 返回
        </a-button>
        <span>{{ dashboardTitle }}</span>
      </div>
      <a-space>
        <a-button v-if="pages.length > 1" @click="switchToPrevPage" :disabled="currentPageIndex === 0">上一页</a-button>
        <a-select
          v-if="pages.length > 1"
          v-model:value="currentPageId"
          size="small"
          style="width: 128px"
        >
          <a-select-option v-for="page in pages" :key="page.id" :value="page.id">{{ page.name }}</a-select-option>
        </a-select>
        <a-button v-if="pages.length > 1" @click="switchToNextPage" :disabled="currentPageIndex === pages.length - 1">下一页</a-button>
        <a-tag v-if="hasActiveInteractions" color="cyan">联动 {{ activeInteractionSources.length }}</a-tag>
        <a-dropdown v-if="activeInteractionSources.length > 0" trigger="click">
          <a-button>清除来源</a-button>
          <template #overlay>
            <a-menu>
              <a-menu-item v-for="source in activeInteractionSources" :key="source.id" @click="clearInteractionSource(source.id)">
                {{ source.label }}
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
        <a-button v-if="hasActiveInteractions" @click="clearInteractions">清除全部</a-button>
        <a-tooltip :title="previewActualSize ? '恢复适应画布' : '按实际尺寸检查文字和细节'">
          <a-button
            :type="previewActualSize ? 'primary' : 'default'"
            :aria-pressed="previewActualSize"
            aria-label="1:1检查"
            @click="previewActualSize = !previewActualSize"
          >
            <template #icon><FullscreenOutlined aria-hidden="true" /></template>
            1:1检查
          </a-button>
        </a-tooltip>
        <a-button @click="goToEditor">编辑</a-button>
        <a-button type="primary" @click="goToPublish">发布</a-button>
      </a-space>
    </div>

    <div class="preview-spin">
      <a-spin :spinning="loading" tip="加载中...">
        <div class="preview-shell">
          <div v-if="hasActiveInteractions" class="preview-interaction-chip-bar" role="status" aria-live="polite">
            <span class="preview-interaction-chip-bar__label">当前联动</span>
            <template v-if="activeInteractionSources.length > 0">
              <button
                v-for="source in activeInteractionSources"
                :key="source.id"
                type="button"
                class="preview-interaction-chip"
                @click="clearInteractionSource(source.id)"
              >
                {{ source.label }}
                <span>清除来源</span>
              </button>
            </template>
            <span v-else class="preview-interaction-chip-bar__empty">筛选器条件已生效</span>
            <a-button size="small" type="link" @click="clearInteractions">清除全部</a-button>
          </div>
          <div
            ref="previewBodyRef"
            class="preview-body"
            :class="{ 'preview-body--actual-size': previewActualSize }"
          >
            <a-result
              v-if="error"
              status="error"
              title="看板预览加载失败"
              sub-title="请检查看板配置和数据源状态"
            >
              <template #extra>
                <a-button type="primary" @click="loadData">重试</a-button>
              </template>
            </a-result>

            <template v-else>
              <DashboardCanvasRenderer
                :components="currentComponents"
                :canvas-style="canvasStyleConfig"
                :theme-runtime="previewThemeRuntime"
                :layout-mode="previewCanvasRenderMode"
                :framing="previewActualSize ? 'authored' : 'optimize'"
                :viewport="previewBodySize"
                :refreshing-component-ids="refreshingComponentIds"
                readonly
              />
              <a-empty
                v-if="currentComponents.length === 0"
                class="preview-empty-overlay"
                description="当前分页暂无组件"
              />
            </template>
          </div>
          <div v-if="pages.length > 1" class="preview-page-bar">
            <a-button size="small" @click="switchToPrevPage" :disabled="currentPageIndex === 0">上一页</a-button>
            <a-button
              v-for="(page, index) in pages"
              :key="page.id"
              size="small"
              :type="page.id === currentPageId ? 'primary' : 'default'"
              @click="currentPageId = page.id"
            >
              {{ page.name || ('页面' + (index + 1)) }}
            </a-button>
            <span class="preview-page-count">分页 {{ currentPageIndex + 1 }}/{{ pages.length }}</span>
            <a-button size="small" @click="switchToNextPage" :disabled="currentPageIndex === pages.length - 1">下一页</a-button>
          </div>
        </div>
      </a-spin>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import type { ChartDataResult } from "@sanqingqi/schemas";
import { useRoute, useRouter } from "vue-router";
import { ArrowLeftOutlined, FullscreenOutlined } from "@ant-design/icons-vue";
import {
  getDashboard,
  getDashboardComponentDefinitions,
  getDashboardConfig,
  getDashboardRevisions,
  previewDashboard,
} from "@/services/dashboardCenter";
import {
  mergeAnalysisOwnedComponentDefinitions,
  useDashboardLiveSync,
} from "@/composables/useDashboardLiveSync";
import { useDashboardEditorStore } from "@/stores/dashboardEditor";
import type { CanvasStyle, DashboardPage, EditorComponent } from "@/types/dashboard-center";
import {
  affectedRuntimeComponentIds,
  buildDashboardRuntimePayload,
  dashboardFilterRefreshDebounceMs,
  dashboardRuntimeFingerprint,
  DashboardRequestCoordinator,
  planDashboardRefresh,
  type DashboardComponentRequestToken,
  type DashboardRuntimeChange,
  type DashboardRefreshReason,
} from "@shared/dashboardRuntime";
import { dashboardFilterValueKey } from "@shared/dashboardFilterLinkage";
import {
  normalizeDashboardCanvasStyleForLayout,
  resolveDashboardLayoutMode,
  resolveDashboardPreviewBackground,
  resolveDashboardPreviewChrome,
} from "@shared/dashboardPreviewLayout";
import { resolveDashboardThemeRuntime } from "@shared/dashboardThemes";
import { visibleDashboardLayoutComponents } from "@shared/dashboardLayoutVariants";
import DashboardCanvasRenderer from "./DashboardCanvasRenderer.vue";

const route = useRoute();
const router = useRouter();
const store = useDashboardEditorStore();

const loading = ref(false);
const error = ref(false);
const dashboardTitle = ref("看板预览");
const components = ref<EditorComponent[]>([]);
const pages = ref<DashboardPage[]>([{ id: "page_1", name: "页面1", order: 1 }]);
const currentPageId = ref("page_1");
const canvasStyleConfig = ref<CanvasStyle>({
  width: 1920,
  height: 1080,
  scale: 1,
  backgroundColor: "#f0f2f5",
  backgroundImage: null,
  grid: 10,
});
const previewBodyRef = ref<HTMLElement | null>(null);
const previewBodySize = ref({ width: 1440, height: 760 });
const previewActualSize = ref(false);
const previewLayoutMode = computed(() => resolveDashboardLayoutMode(canvasStyleConfig.value));
const previewCanvasRenderMode = computed(() => 'canvas' as const);
const refreshingComponentIds = ref(new Set<string>());
const refreshingVersions = new Map<string, number>();
let previewResizeObserver: ResizeObserver | null = null;

const MIN_REFRESH_FEEDBACK_MS = 180;
let previewFilterRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let previewInteractionRefreshQueued = false;
let previewInteractionRefreshGeneration = 0;
let pendingFilterChanges: DashboardRuntimeChange[] = [];
let pendingInteractionChanges: DashboardRuntimeChange[] = [];
const requestCoordinator = new DashboardRequestCoordinator();
const liveSync = useDashboardLiveSync({
  fetchRevision: async (etag) => {
    const id = String(route.params.id || '');
    if (!id) return { status: 304, etag, data: null };
    const response = await getDashboardRevisions(id, store.journalRevision || "0", etag || store.revisionEtag);
    if (response.etag) store.setRevisionEtag(response.etag);
    if (response.data) store.setRevisionContext(response.data, response.etag);
    return { status: response.status, etag: response.etag, data: response.data ?? null };
  },
  isDirty: () => false,
  onRemoveComponents: (ids) => {
    const removeIds = new Set(ids);
    components.value = components.value.filter((component) => !removeIds.has(component.id));
    store.removeComponentsByIds(ids);
  },
  onFetchComponentDefinitions: (ids) => getDashboardComponentDefinitions(String(route.params.id || ''), ids),
  onMergeAnalysisDefinitions: (fragments) => {
    const merged = mergeAnalysisOwnedComponentDefinitions(components.value, fragments as any);
    components.value = merged.components as EditorComponent[];
    store.loadConfig(components.value, canvasStyleConfig.value, pages.value, currentPageId.value, {
      recordSnapshot: false,
      preserveInteractions: true,
      resetBaseline: false,
    });
  },
  onRefreshData: (ids) => refreshPreviewData([], ids, "dataRevision"),
  onReloadConfig: () => loadData(),
});

const previewThemeRuntime = computed(() => resolveDashboardThemeRuntime({
  layoutMode: previewLayoutMode.value,
  themeId: canvasStyleConfig.value.themeId,
  themeSnapshot: store.themeSnapshot,
  dashboardOverrides: canvasStyleConfig.value.dashboardVisualOverrides,
}));
const previewRenderTokens = computed(() => previewThemeRuntime.value.tokens);
const previewChrome = computed(() => resolveDashboardPreviewChrome(
  previewThemeRuntime.value.mode,
));
const previewTokenStyle = computed(() => {
  const chrome = previewChrome.value;
  const previewBackground = resolveDashboardPreviewBackground(
    canvasStyleConfig.value.backgroundColor,
    previewThemeRuntime.value.mode,
  );
  return {
    '--dashboard-page-active-surface': previewRenderTokens.value.state.selectedSurface,
    '--dashboard-page-inactive-surface': previewRenderTokens.value.surface.component,
    '--dashboard-page-active-text': previewRenderTokens.value.state.accent,
    '--dashboard-page-inactive-text': previewRenderTokens.value.text.secondary,
    '--dashboard-page-border': previewRenderTokens.value.border.subtle,
    '--preview-page-background': previewBackground,
    '--preview-stage-background': previewBackground,
    '--preview-toolbar-background': chrome.toolbarBackground,
    '--preview-toolbar-text': chrome.toolbarText,
    '--preview-secondary-text': chrome.secondaryText,
    '--preview-border': chrome.border,
    '--preview-chip-background': chrome.chipBackground,
    '--preview-chip-text': chrome.chipText,
    '--preview-shadow': chrome.shadow,
  };
});

const currentPageIndex = computed(() => pages.value.findIndex((page) => page.id === currentPageId.value));
const activeLayoutComponents = computed(() => visibleDashboardLayoutComponents(components.value));
const currentComponents = computed(() =>
  activeLayoutComponents.value.filter((component) => (component.pageId || pages.value[0]?.id || "page_1") === currentPageId.value)
);
const hasActiveInteractions = computed(() => {
  const payload = store.buildInteractionPayload();
  return Object.keys(payload.interactionFilters || {}).length > 0 || Object.keys(payload.drillStates || {}).length > 0;
});
const activeInteractionSources = computed(() => {
  const ids = new Set<string>();
  Object.entries(store.chartSelections).forEach(([componentId, selection]) => {
    if (selection) ids.add(componentId);
  });
  Object.entries(store.drillStates).forEach(([componentId, state]) => {
    if (state && (state.levelIndex > 0 || state.path.length > 0)) ids.add(componentId);
  });
  return [...ids].map((id) => {
    const component = activeLayoutComponents.value.find((item) => item.id === id || item.componentCode === id);
    return { id, label: component?.viewConfig?.title || component?.label || id };
  });
});

function normalizePages(rawPages: any[] | undefined): DashboardPage[] {
  if (!Array.isArray(rawPages) || rawPages.length === 0) return [{ id: "page_1", name: "页面1", order: 1 }];
  return rawPages.map((page, index) => ({
    id: page.id || "page_" + (index + 1),
    name: page.name || "页面" + (index + 1),
    order: page.order || index + 1,
  }));
}

function normalizeChartDataResult(input: Record<string, any>): ChartDataResult & Record<string, unknown> {
  const rows = Array.isArray(input.rows) ? input.rows : [];
  const categories = Array.isArray(input.categories) ? input.categories.map(String) : [];
  const series = Array.isArray(input.series) ? input.series : [];
  const errorMessage = typeof input.error === "string" ? input.error : "";
  const state = ["ready", "empty", "invalid-config", "query-error", "stale-data"].includes(input.state)
    ? input.state as ChartDataResult["state"]
    : errorMessage
      ? "query-error"
      : rows.length > 0
        ? "ready"
        : "empty";
  const chartId = String(input.chartId || input.id || input.componentCode || input.componentId || "");
  const diagnostics = Array.isArray(input.diagnostics)
    ? input.diagnostics
    : errorMessage
      ? [{ chartId, code: "QUERY_ERROR", message: errorMessage }]
      : [];
  return {
    ...input,
    chartId,
    state,
    rows,
    categories,
    series,
    diagnostics,
    sourceFingerprint: String(input.sourceFingerprint || ""),
  } as ChartDataResult & Record<string, unknown>;
}

function normalizeComponents(
  rawComponents: any[],
  firstPageId: string,
  previewComponents: Array<Record<string, unknown>> = [],
): EditorComponent[] {
  const previewMap = new Map<string, Record<string, unknown>>();
  previewComponents.forEach((item: any) => {
    const normalized = normalizeChartDataResult(item);
    const keys = [normalized.id, normalized.componentCode, normalized.componentId].filter(Boolean).map(String);
    keys.forEach((key) => previewMap.set(key, normalized));
  });

  return rawComponents.map((component: any) => ({
    ...component,
    id: component.id || component.componentCode,
    innerType: component.innerType || component.componentType,
    label: component.label || component.title,
    x: component.x ?? 2,
    y: component.y ?? 2,
    sizeX: component.sizeX ?? 36,
    sizeY: component.sizeY ?? 18,
    pageId: component.pageId || firstPageId,
    style: component.style || {
      width: 400,
      height: 300,
      rotate: 0,
      opacity: 1,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: "solid",
      borderColor: "transparent",
      backgroundColor: "transparent",
      backgroundImage: null,
      boxShadow: "none",
      fontSize: 14,
      color: "inherit",
      fontWeight: "normal",
      textAlign: "left",
    },
    previewData: previewMap.get(String(component.id || component.componentCode)) || null,
  }));
}

function mergePreviewComponents(previewComponents: Array<Record<string, unknown>>, componentIds?: string[]) {
  store.rememberPreviewSnapshot(String(route.params.id || ''), { components: previewComponents });
  const scope = new Set((componentIds || []).map((componentId) => String(componentId || "").trim()).filter(Boolean));
  const previewMap = new Map<string, Record<string, unknown>>();
  previewComponents.forEach((item: any) => {
    const normalized = normalizeChartDataResult(item);
    [normalized.id, normalized.componentCode, normalized.componentId].filter(Boolean).forEach((key) => {
      previewMap.set(String(key), normalized);
    });
  });
  components.value = components.value.map((component: any) => {
    const componentId = String(component.id || component.componentCode || "");
    const componentCode = String(component.componentCode || "");
    if (scope.size > 0 && !scope.has(componentId) && !scope.has(componentCode)) return component;
    return {
      ...component,
      previewPending: false,
      previewData: previewMap.get(componentId) || previewMap.get(componentCode) || component.previewData || null,
    };
  });
  store.loadConfig(components.value, canvasStyleConfig.value, pages.value, currentPageId.value, {
    recordSnapshot: false,
    preserveInteractions: true,
  });
  store.editMode = "preview";
}

function requestGenerationForComponent(token: DashboardComponentRequestToken | number, componentId: string) {
  return typeof token === "number" ? token : token.componentGenerations[componentId] ?? token.version;
}

function setRefreshingComponents(componentIds: string[], token: DashboardComponentRequestToken | number) {
  const next = new Set(refreshingComponentIds.value);
  componentIds.forEach((componentId) => {
    refreshingVersions.set(componentId, requestGenerationForComponent(token, componentId));
    next.add(componentId);
  });
  refreshingComponentIds.value = next;
}

function clearRefreshingComponents(componentIds: string[], token: DashboardComponentRequestToken | number) {
  const next = new Set(refreshingComponentIds.value);
  componentIds.forEach((componentId) => {
    if (refreshingVersions.get(componentId) !== requestGenerationForComponent(token, componentId)) return;
    refreshingVersions.delete(componentId);
    next.delete(componentId);
  });
  refreshingComponentIds.value = next;
}

function dashboardRuntimeInput() {
  return {
    components: activeLayoutComponents.value as any[],
    currentPageId: currentPageId.value,
    filterValues: store.filterValues,
    chartSelections: store.chartSelections,
    drillStates: store.drillStates,
  };
}

function buildRuntimeFilterPayload(componentIds?: string[], refreshReason?: DashboardRefreshReason) {
  const payload = buildDashboardRuntimePayload(dashboardRuntimeInput());
  return {
    ...payload,
    ...(componentIds?.length ? { componentIds } : {}),
    ...(refreshReason ? { refreshReason } : {}),
  };
}

function affectedComponentIds(changes: DashboardRuntimeChange[]) {
  const ids = new Set<string>();
  changes.forEach((change) => {
    affectedRuntimeComponentIds({ ...dashboardRuntimeInput(), change }).forEach((id) => ids.add(id));
  });
  return [...ids];
}

function refreshReasonForChanges(changes: DashboardRuntimeChange[]): DashboardRefreshReason | undefined {
  if (changes.some((change) => change.kind === "selection")) return "clickLinkage";
  if (changes.some((change) => change.kind === "drill")) return "drilldown";
  if (changes.some((change) => change.kind === "filter")) return "filterChange";
  if (changes.some((change) => change.kind === "page")) return "initialLoad";
  return undefined;
}

function refreshPlanForChanges(
  changes: DashboardRuntimeChange[],
  explicitComponentIds?: string[],
  explicitReason?: DashboardRefreshReason,
) {
  const reason = explicitReason || refreshReasonForChanges(changes);
  if (explicitComponentIds) return { componentIds: explicitComponentIds, reason };
  if (!reason) return { componentIds: undefined, reason };
  if (reason === "filterChange") {
    return {
      componentIds: planDashboardRefresh({
        ...dashboardRuntimeInput(),
        reason,
        changedFilterIds: changes.filter((change) => change.kind === "filter").map((change) => String(change.componentId || "")),
      }).componentIds,
      reason,
    };
  }
  if (reason === "clickLinkage" || reason === "drilldown") {
    const componentIds = new Set<string>();
    changes
      .filter((change) => change.kind === "selection" || change.kind === "drill")
      .forEach((change) => {
        planDashboardRefresh({
          ...dashboardRuntimeInput(),
          reason: change.kind === "selection" ? "clickLinkage" : "drilldown",
          sourceComponentId: change.componentId,
        }).componentIds.forEach((id) => componentIds.add(id));
      });
    return { componentIds: [...componentIds], reason };
  }
  return { componentIds: affectedComponentIds(changes), reason };
}

async function refreshPreviewData(
  changes: DashboardRuntimeChange[] = [],
  explicitComponentIds?: string[],
  explicitReason?: DashboardRefreshReason,
) {
  const id = route.params.id as string;
  if (!id || activeLayoutComponents.value.length === 0) return;
  const plan = refreshPlanForChanges(changes, explicitComponentIds, explicitReason);
  const componentIds = plan.componentIds;
  if (changes.length && componentIds?.length === 0) return;
  const payload = buildRuntimeFilterPayload(componentIds, plan.reason);
  const refreshingIds = componentIds || currentComponents.value
    .filter((component) => component.innerType === 'chart' || component.innerType === 'metricCard')
    .map((component) => component.id);
  const requestToken = requestCoordinator.beginComponentRequest(refreshingIds);
  setRefreshingComponents(refreshingIds, requestToken);
  const feedbackStartedAt = Date.now();
  const fingerprint = `${id}:${dashboardRuntimeFingerprint(payload)}`;
  try {
    const preview = await requestCoordinator.runAbortable(
      fingerprint,
      refreshingIds,
      (signal) => previewDashboard(id, payload, { signal, suppressErrorMessage: true }),
    );
    const previewComponents = ((preview as any)?.components || []) as Array<Record<string, unknown>>;
    const currentRefreshingIds = requestCoordinator.currentComponentIdsForRequest(requestToken, refreshingIds);
    if (currentRefreshingIds.length === 0) {
      requestCoordinator.discardStaleForComponents(requestToken, refreshingIds);
      return;
    }
    const currentResponseComponents = requestCoordinator.currentComponentsFromResponse(requestToken, previewComponents, refreshingIds);
    if (!requestCoordinator.isCurrentForComponents(requestToken, refreshingIds)) {
      requestCoordinator.discardStaleForComponents(requestToken, refreshingIds);
    }
    mergePreviewComponents(currentResponseComponents, currentRefreshingIds);
  } catch (e) {
    if (!requestCoordinator.isCurrentForComponents(requestToken, refreshingIds)) return;
    console.error("[DashboardPreview] Refresh preview data failed:", e);
  } finally {
    const remainingFeedback = MIN_REFRESH_FEEDBACK_MS - (Date.now() - feedbackStartedAt);
    if (remainingFeedback > 0) await new Promise((resolve) => setTimeout(resolve, remainingFeedback));
    clearRefreshingComponents(refreshingIds, requestToken);
  }
}

function mergeRuntimeChanges(
  previous: DashboardRuntimeChange[],
  next: DashboardRuntimeChange[],
): DashboardRuntimeChange[] {
  const merged = new Map<string, DashboardRuntimeChange>();
  [...previous, ...next].forEach((change) => {
    merged.set(`${change.kind}:${change.componentId || ''}`, change);
  });
  return [...merged.values()];
}

function scheduleFilterRefresh(changes: DashboardRuntimeChange[]) {
  pendingFilterChanges = mergeRuntimeChanges(pendingFilterChanges, changes);
  if (previewFilterRefreshTimer) clearTimeout(previewFilterRefreshTimer);
  const debounceMs = dashboardFilterRefreshDebounceMs(
    currentComponents.value as any[],
    pendingFilterChanges.map((change) => String(change.componentId || '')).filter(Boolean),
  );
  previewFilterRefreshTimer = setTimeout(() => {
    const changesToApply = pendingFilterChanges;
    pendingFilterChanges = [];
    previewFilterRefreshTimer = null;
    void refreshPreviewData(changesToApply);
  }, debounceMs);
}

function scheduleInteractionRefresh(changes: DashboardRuntimeChange[]) {
  pendingInteractionChanges = mergeRuntimeChanges(pendingInteractionChanges, changes);
  if (previewInteractionRefreshQueued) return;
  previewInteractionRefreshQueued = true;
  const generation = previewInteractionRefreshGeneration;
  requestAnimationFrame(() => queueMicrotask(() => {
    if (generation !== previewInteractionRefreshGeneration) return;
    const changesToApply = pendingInteractionChanges;
    pendingInteractionChanges = [];
    previewInteractionRefreshQueued = false;
    void refreshPreviewData(changesToApply);
  }));
}

function changedRecordKeys(nextJson: string, previousJson: string) {
  const next = JSON.parse(nextJson || "{}") as Record<string, unknown>;
  const previous = JSON.parse(previousJson || "{}") as Record<string, unknown>;
  return [...new Set([...Object.keys(next), ...Object.keys(previous)])]
    .filter((key) => JSON.stringify(next[key]) !== JSON.stringify(previous[key]));
}

function filterChangesForValueKeys(valueKeys: string[]): DashboardRuntimeChange[] {
  const changedKeys = new Set(valueKeys);
  return currentComponents.value
    .filter((component) => component.innerType === "filter")
    .filter((component) => changedKeys.has(dashboardFilterValueKey(component as any)))
    .map((component) => ({ kind: "filter", componentId: component.id }));
}

async function syncPreviewRevision(id: string) {
  const response = await getDashboardRevisions(id, store.journalRevision || "0", store.revisionEtag);
  if (response.etag) {
    store.setRevisionEtag(response.etag);
    liveSync.setEtag(response.etag);
  }
  if (response.data) {
    store.setRevisionContext(response.data, response.etag);
    liveSync.setCurrentRevision(response.data);
  }
}

async function mergeInitialPreviewDataInBackground(
  requestToken: DashboardComponentRequestToken,
  initialComponentIds: string[],
  previewPromise: Promise<unknown>,
) {
  try {
    const preview = await previewPromise;
    const previewComponents = ((preview as any)?.components || []) as Array<Record<string, unknown>>;
    const currentInitialComponentIds = requestCoordinator.currentComponentIdsForRequest(requestToken, initialComponentIds);
    if (currentInitialComponentIds.length === 0) {
      requestCoordinator.discardStaleForComponents(requestToken, initialComponentIds);
      return;
    }
    const currentResponseComponents = requestCoordinator.currentComponentsFromResponse(requestToken, previewComponents, initialComponentIds);
    mergePreviewComponents(currentResponseComponents, currentInitialComponentIds);
  } catch (e: any) {
    const currentInitialComponentIds = requestCoordinator.currentComponentIdsForRequest(requestToken, initialComponentIds);
    if (currentInitialComponentIds.length === 0) return;
    if (e?.name !== "AbortError") console.error("[DashboardPreview] Initial preview data failed:", e);
    mergePreviewComponents([], currentInitialComponentIds);
  }
}

async function loadData() {
  const id = route.params.id as string;
  if (!id) {
    error.value = true;
    return;
  }

  loading.value = true;
  error.value = false;
  try {
    const [config, detail] = await Promise.all([
      getDashboardConfig(id),
      getDashboard(id).catch(() => null),
    ]);
    dashboardTitle.value = detail?.dashboardName || "看板预览";
    canvasStyleConfig.value = normalizeDashboardCanvasStyleForLayout({
      ...canvasStyleConfig.value,
      ...((config as any).canvasStyle || {}),
    }) as CanvasStyle;
    pages.value = normalizePages((config as any).pages);
    currentPageId.value = (config as any).currentPageId && pages.value.some((page) => page.id === (config as any).currentPageId)
      ? (config as any).currentPageId
      : pages.value[0].id;
    const normalizedComponents = normalizeComponents((config.components || []) as any[], pages.value[0].id).map((component) => {
      const rawSnapshot = store.getPreviewSnapshot(id, component.id);
      const snapshot = rawSnapshot && typeof rawSnapshot === "object"
        ? normalizeChartDataResult(rawSnapshot as Record<string, any>)
        : null;
      return {
        ...component,
        previewData: snapshot || component.previewData,
        previewPending: !snapshot,
      };
    });
    components.value = normalizedComponents;
    store.dashboardId = id;
    store.dashboardName = dashboardTitle.value;
    store.loadConfig(components.value, canvasStyleConfig.value, pages.value, currentPageId.value, { recordSnapshot: false });
    store.editMode = "preview";
    const initialComponentIds = currentComponents.value
      .filter((component) => component.innerType === 'chart' || component.innerType === 'metricCard')
      .map((component) => component.id);
    const initialPayload = buildRuntimeFilterPayload(initialComponentIds, "initialLoad");
    const requestToken = requestCoordinator.beginComponentRequest(initialComponentIds);
    const previewPromise = requestCoordinator.runAbortable(
      `${id}:initial:${dashboardRuntimeFingerprint(initialPayload)}`,
      initialComponentIds,
      (signal) => previewDashboard(id, initialPayload, { signal, suppressErrorMessage: true }),
    );
    void previewPromise.catch(() => undefined);
    await syncPreviewRevision(id);
    loading.value = false;
    void mergeInitialPreviewDataInBackground(requestToken, initialComponentIds, previewPromise);
  } catch (e) {
    console.error("[DashboardPreview] Load failed:", e);
    error.value = true;
  } finally {
    loading.value = false;
  }
}

function switchToPrevPage() {
  const idx = currentPageIndex.value;
  if (idx > 0) currentPageId.value = pages.value[idx - 1].id;
}

function switchToNextPage() {
  const idx = currentPageIndex.value;
  if (idx >= 0 && idx < pages.value.length - 1) currentPageId.value = pages.value[idx + 1].id;
}

function refreshPreviewBodySize() {
  const body = previewBodyRef.value;
  if (!body) return;
  previewBodySize.value = { width: body.clientWidth, height: body.clientHeight };
}

function goToEditor() {
  router.push(`/dashboard-center/dashboards/${route.params.id}/editor`);
}

function goToPublish() {
  router.push(`/publish-center/dashboards/${route.params.id}`);
}

function clearInteractions() {
  const componentIds = currentComponents.value
    .filter((component) => component.innerType === "chart" || component.innerType === "metricCard")
    .map((component) => component.id);
  store.clearDashboardInteractions();
  refreshPreviewData([], componentIds);
}

function clearInteractionSource(componentId: string) {
  const componentIds = affectedComponentIds([
    { kind: "selection", componentId },
    { kind: "drill", componentId },
  ]);
  store.clearDashboardInteractionSource(componentId);
  refreshPreviewData([], componentIds.length ? componentIds : [componentId]);
}

onMounted(async () => {
  refreshPreviewBodySize();
  if (previewBodyRef.value && typeof ResizeObserver !== 'undefined') {
    previewResizeObserver = new ResizeObserver(refreshPreviewBodySize);
    previewResizeObserver.observe(previewBodyRef.value);
  }
  await loadData();
  liveSync.start();
});

onUnmounted(() => {
  liveSync.stop();
  requestCoordinator.nextVersion();
  if (previewFilterRefreshTimer) clearTimeout(previewFilterRefreshTimer);
  previewInteractionRefreshGeneration += 1;
  previewInteractionRefreshQueued = false;
  pendingInteractionChanges = [];
  previewResizeObserver?.disconnect();
  previewResizeObserver = null;
  store.resetEditor();
});

watch(() => route.params.id, (n, o) => {
  if (n && n !== o) loadData();
});

watch(
  () => JSON.stringify(store.filterValues),
  (next, previous) => {
    const changes = filterChangesForValueKeys(changedRecordKeys(next, previous));
    scheduleFilterRefresh(changes);
  },
);

watch(
  () => JSON.stringify({ selections: store.chartSelections, drills: store.drillStates }),
  (next, previous) => {
    const nextState = JSON.parse(next || "{}") as { selections?: Record<string, unknown>; drills?: Record<string, unknown> };
    const previousState = JSON.parse(previous || "{}") as { selections?: Record<string, unknown>; drills?: Record<string, unknown> };
    const selectionChanges = changedRecordKeys(
      JSON.stringify(nextState.selections || {}),
      JSON.stringify(previousState.selections || {}),
    ).map((componentId) => ({ kind: "selection" as const, componentId }));
    const drillChanges = changedRecordKeys(
      JSON.stringify(nextState.drills || {}),
      JSON.stringify(previousState.drills || {}),
    ).map((componentId) => ({ kind: "drill" as const, componentId }));
    scheduleInteractionRefresh([...selectionChanges, ...drillChanges]);
  },
);

watch(currentPageId, (pageId, previousPageId) => {
  store.currentPageId = pageId;
  if (!previousPageId || pageId === previousPageId || loading.value || !store.dashboardId) return;
  refreshPreviewData([{ kind: "page", componentId: pageId }]);
});
</script>

<style scoped>
.dashboard-preview {
  height: 100dvh;
  min-height: 0;
  overflow: hidden;
  background-color: var(--preview-page-background);
  display: flex;
  flex-direction: column;
  color: var(--preview-toolbar-text);
}

.preview-toolbar {
  height: 56px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 0 18px;
  background: var(--preview-toolbar-background);
  border-bottom: 1px solid var(--preview-border);
  backdrop-filter: blur(18px);
  box-shadow: 0 8px 24px var(--preview-shadow);
}

.preview-toolbar :deep(.ant-btn),
.preview-toolbar :deep(.ant-select-selector) {
  border-color: var(--preview-border);
}

.preview-title {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  font-size: 16px;
  font-weight: 650;
  color: var(--preview-toolbar-text);
}

.preview-title span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.preview-spin {
  flex: 1;
  min-height: 0;
  display: block;
}

.preview-spin > :deep(.ant-spin-nested-loading),
.preview-spin > :deep(.ant-spin-nested-loading > .ant-spin-container) { height: 100%; min-height: 0; }
.preview-spin > :deep(.ant-spin-nested-loading > .ant-spin-container) { display: flex; flex-direction: column; }

.preview-shell {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  position: relative;
  padding: 14px 18px 16px;
}

.preview-interaction-chip-bar {
  position: absolute;
  z-index: 12;
  top: 24px;
  left: 50%;
  transform: translateX(-50%);
  pointer-events: none;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: min(1180px, calc(100% - 56px));
  padding: 8px 12px;
  border: 1px solid var(--preview-border);
  border-radius: 999px;
  background: var(--preview-chip-background);
  color: var(--preview-chip-text);
  box-shadow: 0 10px 26px var(--preview-shadow);
}

.preview-interaction-chip-bar__label {
  font-size: 12px;
  color: var(--preview-secondary-text);
}

.preview-interaction-chip-bar__empty {
  font-size: 12px;
  color: var(--preview-secondary-text);
}

.preview-interaction-chip {
  appearance: none;
  border: 1px solid rgba(20, 184, 166, 0.45);
  border-radius: 999px;
  padding: 4px 9px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: rgba(20, 184, 166, 0.14);
  color: var(--preview-chip-text);
  font-size: 12px;
  line-height: 1.2;
  cursor: pointer;
  transition: border-color 0.16s ease, background 0.16s ease, transform 0.16s ease;
}

.preview-interaction-chip,
.preview-interaction-chip-bar :deep(.ant-btn) {
  pointer-events: auto;
}

.preview-interaction-chip:hover {
  border-color: rgba(94, 234, 212, 0.78);
  background: rgba(20, 184, 166, 0.24);
  transform: translateY(-1px);
}

.preview-interaction-chip span {
  color: var(--preview-chip-text);
}

.preview-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  position: relative;
  display: flex;
  align-items: stretch;
  padding: 0;
  border: 1px solid var(--preview-border);
  border-radius: 12px;
  background: transparent;
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.36), 0 18px 48px var(--preview-shadow);
}

.preview-body--actual-size {
  overflow: auto;
  align-items: flex-start;
}

.preview-empty-overlay {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  margin: 0;
}

.preview-body :deep(.dashboard-canvas-renderer) {
  box-shadow: none;
}

.preview-body :deep(.dashboard-canvas-renderer__canvas) {
  border-color: transparent;
  border-radius: 0;
}

.preview-page-bar {
  min-height: 48px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 10px auto 0;
  max-width: min(1180px, 100%);
  padding: 0 12px;
  border: 1px solid var(--preview-border);
  border-radius: 999px;
  background: var(--preview-chip-background);
  overflow-x: auto;
  box-shadow: 0 -8px 24px var(--preview-shadow);
}
.preview-page-bar :deep(.ant-btn-default) { background: var(--dashboard-page-inactive-surface); color: var(--dashboard-page-inactive-text); border-color: var(--dashboard-page-border); }
.preview-page-bar :deep(.ant-btn-primary) { background: var(--dashboard-page-active-surface); color: var(--dashboard-page-active-text); border-color: var(--dashboard-page-active-text); }
.preview-page-count { color: var(--dashboard-page-inactive-text); font-size: 12px; margin-left: auto; white-space: nowrap; }
</style>
