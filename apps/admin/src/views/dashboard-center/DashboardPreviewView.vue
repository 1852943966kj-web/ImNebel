<template>
  <div class="dashboard-preview">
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
        <a-button v-if="hasActiveInteractions" @click="clearInteractions">清除联动</a-button>
        <a-button @click="goToEditor">编辑</a-button>
        <a-button type="primary" @click="goToPublish">发布</a-button>
      </a-space>
    </div>

    <a-spin class="preview-spin" :spinning="loading" tip="加载中...">
      <div class="preview-shell">
        <div class="preview-body">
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

          <a-empty v-else-if="currentComponents.length === 0" description="当前分页暂无组件" />

          <div v-else class="preview-workbench" :style="workbenchStyle">
            <div class="preview-canvas" :style="canvasStyle">
              <div
                v-for="comp in currentComponents"
                :key="comp.id"
                class="preview-widget"
                :style="widgetStyle(comp)"
              >
                <component :is="resolvePreviewComponent(comp)" :element="comp" />
              </div>
            </div>
          </div>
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
</template>

<script setup lang="ts">
import { computed, markRaw, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import type { Component } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ArrowLeftOutlined } from "@ant-design/icons-vue";
import { getDashboard, getDashboardConfig, previewDashboard } from "@/services/dashboardCenter";
import { useDashboardEditorStore } from "@/stores/dashboardEditor";
import type { CanvasStyle, DashboardPage, EditorComponent } from "@/types/dashboard-center";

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
const viewportWidth = ref(1440);
const viewportHeight = ref(900);

const componentMap = shallowRef<Record<string, Component>>({});
let previewRefreshTimer: ReturnType<typeof setTimeout> | null = null;

const scaleVal = computed(() => {
  const availableWidth = Math.max(320, viewportWidth.value - 360);
  const reservedHeight = pages.value.length > 1 ? 188 : 140;
  const availableHeight = Math.max(260, viewportHeight.value - reservedHeight);
  const widthScale = availableWidth / (canvasStyleConfig.value.width || 1920);
  const heightScale = availableHeight / (canvasStyleConfig.value.height || 1080);
  return Math.min(1, Math.max(0.25, Math.min(widthScale, heightScale)));
});

const currentPageIndex = computed(() => pages.value.findIndex((page) => page.id === currentPageId.value));
const currentComponents = computed(() =>
  components.value.filter((component) => (component.pageId || pages.value[0]?.id || "page_1") === currentPageId.value)
);
const hasActiveInteractions = computed(() => {
  const payload = store.buildInteractionPayload();
  return Object.keys(payload.interactionFilters || {}).length > 0 || Object.keys(payload.drillStates || {}).length > 0;
});

const workbenchStyle = computed(() => ({
  width: `${(canvasStyleConfig.value.width || 1920) * scaleVal.value}px`,
  height: `${(canvasStyleConfig.value.height || 1080) * scaleVal.value}px`,
}));

const canvasStyle = computed(() => ({
  width: `${canvasStyleConfig.value.width || 1920}px`,
  height: `${canvasStyleConfig.value.height || 1080}px`,
  transform: `scale(${scaleVal.value})`,
  transformOrigin: "top left",
  backgroundColor: canvasStyleConfig.value.backgroundColor,
  backgroundImage: canvasStyleConfig.value.backgroundImage ? `url(${canvasStyleConfig.value.backgroundImage})` : undefined,
  backgroundSize: "cover",
  position: "relative" as const,
  overflow: "hidden",
}));

function widgetStyle(comp: EditorComponent): Record<string, string | number> {
  const px = (canvasStyleConfig.value.grid || 10) * 2;
  return {
    left: `${comp.x * px}px`,
    top: `${comp.y * px}px`,
    width: `${comp.sizeX * px}px`,
    height: `${comp.sizeY * px}px`,
    opacity: comp.style?.opacity ?? 1,
    borderRadius: `${comp.style?.borderRadius ?? 6}px`,
    border: `${comp.style?.borderWidth ?? 1}px ${comp.style?.borderStyle ?? "solid"} ${comp.style?.borderColor ?? "#e5e7eb"}`,
    backgroundColor: comp.style?.backgroundColor ?? "#fff",
    boxShadow: comp.style?.boxShadow ?? "none",
    position: "absolute",
  };
}

function resolvePreviewComponent(comp: EditorComponent) {
  return componentMap.value[comp.innerType] || componentMap.value.decoration;
}

function normalizePages(rawPages: any[] | undefined): DashboardPage[] {
  if (!Array.isArray(rawPages) || rawPages.length === 0) return [{ id: "page_1", name: "页面1", order: 1 }];
  return rawPages.map((page, index) => ({
    id: page.id || "page_" + (index + 1),
    name: page.name || "页面" + (index + 1),
    order: page.order || index + 1,
  }));
}

function normalizeComponents(
  rawComponents: any[],
  firstPageId: string,
  previewComponents: Array<Record<string, unknown>> = [],
): EditorComponent[] {
  const previewMap = new Map<string, Record<string, unknown>>();
  previewComponents.forEach((item: any) => {
    const keys = [item.id, item.componentCode, item.componentId].filter(Boolean).map(String);
    keys.forEach((key) => previewMap.set(key, item));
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
      borderColor: "#e8e8e8",
      backgroundColor: "#ffffff",
      backgroundImage: null,
      boxShadow: "0 1px 4px rgba(0,0,0,0.04)",
      fontSize: 14,
      color: "#262626",
      fontWeight: "normal",
      textAlign: "left",
    },
    previewData: previewMap.get(String(component.id || component.componentCode)) || null,
  }));
}

function mergePreviewComponents(previewComponents: Array<Record<string, unknown>>) {
  const previewMap = new Map<string, Record<string, unknown>>();
  previewComponents.forEach((item: any) => {
    [item.id, item.componentCode, item.componentId].filter(Boolean).forEach((key) => {
      previewMap.set(String(key), item);
    });
  });
  components.value = components.value.map((component: any) => ({
    ...component,
    previewData: previewMap.get(String(component.id || component.componentCode)) || component.previewData || null,
  }));
  store.loadConfig(components.value, canvasStyleConfig.value, pages.value, currentPageId.value, {
    recordSnapshot: false,
    preserveInteractions: true,
  });
  store.editMode = "preview";
}

function buildPreviewFilterPayload() {
  const filters: Record<string, unknown> = {};
  components.value
    .filter((component) => component.innerType === "chart" || component.innerType === "metricCard")
    .forEach((component: any) => {
      const activeFilters = store.getActiveFiltersForChart(component.id);
      if (activeFilters.length > 0) {
        filters[component.id] = activeFilters;
      }
    });
  return filters;
}

async function refreshPreviewData() {
  const id = route.params.id as string;
  if (!id || components.value.length === 0) return;
  try {
    const preview = await previewDashboard(id, {
      filters: buildPreviewFilterPayload(),
      ...store.buildInteractionPayload(),
    });
    mergePreviewComponents((preview as any)?.components || []);
  } catch (e) {
    console.error("[DashboardPreview] Refresh preview data failed:", e);
  }
}

async function loadPreviewComponents() {
  const [chart, text, picture, filter, group, decoration, metricCard] = await Promise.all([
    import("@/editor-components/chart/Component.vue"),
    import("@/editor-components/text/Component.vue"),
    import("@/editor-components/picture/Component.vue"),
    import("@/editor-components/filter/Component.vue"),
    import("@/editor-components/group/Component.vue"),
    import("@/editor-components/decoration/Component.vue"),
    import("@/editor-components/metricCard/Component.vue"),
  ]);
  componentMap.value = {
    chart: markRaw(chart.default),
    text: markRaw(text.default),
    picture: markRaw(picture.default),
    filter: markRaw(filter.default),
    group: markRaw(group.default),
    decoration: markRaw(decoration.default),
    metricCard: markRaw(metricCard.default),
  };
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
    await loadPreviewComponents();
    const [config, detail, preview] = await Promise.all([
      getDashboardConfig(id),
      getDashboard(id).catch(() => null),
      previewDashboard(id).catch(() => null),
    ]);
    dashboardTitle.value = detail?.dashboardName || "看板预览";
    canvasStyleConfig.value = (config as any).canvasStyle || canvasStyleConfig.value;
    pages.value = normalizePages((config as any).pages);
    currentPageId.value = (config as any).currentPageId && pages.value.some((page) => page.id === (config as any).currentPageId)
      ? (config as any).currentPageId
      : pages.value[0].id;
    components.value = normalizeComponents((config.components || []) as any[], pages.value[0].id, (preview as any)?.components || []);
    store.dashboardId = id;
    store.dashboardName = dashboardTitle.value;
    store.loadConfig(components.value, canvasStyleConfig.value, pages.value, currentPageId.value, { recordSnapshot: false });
    store.editMode = "preview";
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

function refreshViewport() {
  viewportWidth.value = window.innerWidth;
  viewportHeight.value = window.innerHeight;
}

function goToEditor() {
  router.push(`/dashboard-center/dashboards/${route.params.id}/editor`);
}

function goToPublish() {
  router.push(`/publish-center/dashboards/${route.params.id}`);
}

function clearInteractions() {
  store.clearDashboardInteractions();
  refreshPreviewData();
}

onMounted(() => {
  refreshViewport();
  window.addEventListener("resize", refreshViewport);
  loadData();
});

onUnmounted(() => {
  if (previewRefreshTimer) clearTimeout(previewRefreshTimer);
  window.removeEventListener("resize", refreshViewport);
  store.resetEditor();
});

watch(() => route.params.id, (n, o) => {
  if (n && n !== o) loadData();
});

watch(
  () => JSON.stringify(store.filterValues),
  () => {
    if (previewRefreshTimer) clearTimeout(previewRefreshTimer);
    previewRefreshTimer = setTimeout(refreshPreviewData, 250);
  },
);

watch(
  () => JSON.stringify({ selections: store.chartSelections, drills: store.drillStates }),
  () => {
    if (previewRefreshTimer) clearTimeout(previewRefreshTimer);
    previewRefreshTimer = setTimeout(refreshPreviewData, 150);
  },
);

watch(currentPageId, (pageId) => {
  store.currentPageId = pageId;
});
</script>

<style scoped>
.dashboard-preview { height: 100%; min-height: 0; overflow: hidden; background: #eef2f7; display: flex; flex-direction: column; }
.preview-toolbar {
  height: 56px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between;
  padding: 0 18px; background: #fff; border-bottom: 1px solid #dfe5ee;
}
.preview-title { display: flex; align-items: center; gap: 12px; font-size: 16px; font-weight: 600; color: #1f2937; }
.preview-spin { flex: 1; min-height: 0; display: block; }
.preview-spin :deep(.ant-spin-container) { height: 100%; min-height: 0; display: flex; flex-direction: column; }
.preview-shell { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.preview-body { flex: 1; min-height: 0; overflow: hidden; padding: 18px 24px; position: relative; display: flex; align-items: center; justify-content: center; }
.preview-workbench { position: relative; margin: 0 auto; }
.preview-canvas {
  position: relative; overflow: hidden; background: #fff;
  border: 1px solid #d9e2ec; box-shadow: 0 18px 42px rgba(31, 45, 61, 0.1);
}
.preview-widget { position: absolute; overflow: hidden; }
.preview-page-bar {
  height: 48px; flex-shrink: 0; display: flex; align-items: center; gap: 8px; padding: 0 18px;
  background: rgba(255,255,255,0.96); border-top: 1px solid #dfe5ee; overflow-x: auto;
  box-shadow: 0 -10px 28px rgba(15,23,42,0.06);
}
.preview-page-bar :deep(.ant-btn-primary) { background: #13b5b1; border-color: #13b5b1; }
.preview-page-count { color: #64748b; font-size: 12px; margin-left: auto; white-space: nowrap; }
</style>
