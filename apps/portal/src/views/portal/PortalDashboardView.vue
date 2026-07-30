<template>
  <div class="dashboard-view" :style="portalTokenStyle">
    <div class="dashboard-spin">
      <a-spin :spinning="loading" tip="正在加载看板数据...">
      <a-result
        v-if="error"
        class="portal-state-card"
        status="error"
        title="数据加载失败，请重试"
        sub-title="看板配置、权限或网络请求可能异常。"
      >
        <template #extra>
          <a-button type="primary" @click="loadAll">重试</a-button>
        </template>
      </a-result>

      <template v-else-if="dashboard">
        <div :class="dashboardLayoutClass">
          <section v-if="portalLayoutMode === 'business'" class="dashboard-toolbar" aria-label="看板信息与分页">
            <RouterLink class="portal-inline-directory" to="/dashboards">看板目录</RouterLink>
            <div class="dashboard-header">
              <div class="header-info">
                <span class="dashboard-kicker">发布看板</span>
                <h1 class="dashboard-title">{{ dashboard.dashboardName }}</h1>
                <p v-if="dashboard.description" class="dashboard-desc">{{ dashboard.description }}</p>
                <p class="dashboard-meta">数据更新于 {{ formatDate(dashboard.dataUpdatedAt) }}</p>
              </div>
              <div class="header-actions">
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
                <a-button v-if="dashboard.allowExport" class="header-secondary-action" :loading="exporting" @click="handleExport">
                  <template #icon><DownloadOutlined aria-hidden="true" /></template>
                  导出
                </a-button>
                <a-button class="header-secondary-action" @click="toggleFavorite" :type="dashboard.isFavorite ? 'primary' : 'default'">
                  <template #icon><StarOutlined :fill="dashboard.isFavorite ? '#fff' : 'none'" aria-hidden="true" /></template>
                  {{ dashboard.isFavorite ? '已收藏' : '收藏' }}
                </a-button>
                <a-dropdown class="portal-secondary-actions" trigger="click">
                  <a-button>更多</a-button>
                  <template #overlay>
                    <a-menu>
                      <a-menu-item v-if="dashboard.allowExport" key="export" @click="handleExport">
                        导出
                      </a-menu-item>
                      <a-menu-item key="favorite" @click="toggleFavorite">
                        {{ dashboard.isFavorite ? '取消收藏' : '收藏' }}
                      </a-menu-item>
                    </a-menu>
                  </template>
                </a-dropdown>
              </div>
            </div>

            <div v-if="portalFilterChips.length > 0" class="portal-filter-chip-bar" aria-label="当前筛选条件">
              <span class="portal-filter-chip-bar__label">当前条件</span>
              <button
                v-for="chip in portalFilterChips"
                :key="`${chip.kind}:${chip.id}`"
                type="button"
                class="portal-filter-chip"
                @click="clearPortalChip(chip)"
              >
                <span>{{ chip.label }}</span>
                <strong>{{ chip.displayValue }}</strong>
                <i aria-hidden="true">×</i>
              </button>
              <a-button v-if="hasActiveInteractions" size="small" type="link" @click="clearInteractions">清除联动</a-button>
            </div>

            <div v-if="pages.length > 1" class="page-switcher">
              <a-button class="page-switcher__nav" size="small" @click="switchToPrevPage" :disabled="currentPageIndex === 0">上一页</a-button>
              <div class="page-switcher__tabs" role="tablist" aria-label="看板分页">
                <a-button
                  v-for="(page, index) in pages"
                  :key="page.id"
                  size="small"
                  :type="page.id === currentPageId ? 'primary' : 'default'"
                  :aria-selected="page.id === currentPageId"
                  role="tab"
                  @click="currentPageId = page.id"
                >
                  {{ page.name || ('页面' + (index + 1)) }}
                </a-button>
              </div>
              <div class="page-switcher__status" aria-live="polite">
                <span class="page-count">分页 {{ currentPageIndex + 1 }}/{{ pages.length }}</span>
                <a-button size="small" @click="switchToNextPage" :disabled="currentPageIndex === pages.length - 1">下一页</a-button>
              </div>
            </div>
          </section>

          <main class="dashboard-canvas-panel">
            <div class="portal-reading-mode-bar" data-portal-reading-mode-control>
              <a-segmented
                v-model:value="portalReadingMode"
                :options="portalReadingModeOptions"
                size="small"
                aria-label="看板阅读模式"
              />
            </div>
            <div
              ref="previewBodyRef"
              :class="['portal-reading-shell', `portal-reading-shell--${portalReadingMode}`]"
              :data-portal-reading-mode="portalReadingMode"
            >
              <DashboardCanvasPresentationRenderer
                :components="currentComponents"
                :canvas-style="rendererCanvasStyle"
                :layout-mode="portalCanvasLayoutMode"
                :framing="portalCanvasFraming"
                :scale-override="portalCanvasScaleOverride"
                :viewport="previewBodySize"
                :refreshing-component-ids="refreshingComponentIds"
                :fit-padding="PORTAL_CANVAS_FIT_PADDING"
                :text-color="portalRenderTokens.text.primary"
                root-class="portal-presentation"
                :widget-class="readingWidgetClass"
                :widget-surface-style="readingWidgetStyle"
              >
                <template #widget="{ component: comp, widget }">
                  <div v-if="isChartLike(comp)" class="portal-chart">
                    <div v-if="drillBreadcrumbs(comp).length > 1" class="drill-breadcrumb">
                    <button
                      v-for="item in drillBreadcrumbs(comp)"
                      :key="item.pathLength"
                      type="button"
                      class="drill-breadcrumb-item"
                      @click.stop="setDrillPathLength(comp.id, item.pathLength)"
                    >
                      {{ item.label }}
                    </button>
                    </div>
                    <RuntimeChartRenderer
                      :spec="chartSpecFor(comp)"
                      :result="runtimeChartResult(comp)"
                      :theme="componentTheme(comp)"
                      :container="runtimeContainer(comp, widget)"
                      :render-state="runtimeRenderState(comp)"
                      :selection="selectionFor(comp)"
                      :format-value="runtimeFormatValue(comp)"
                      :table-rows="tableRows(comp)"
                      :table-columns="tableColumns(comp)"
                      :metric="isMetricCard(comp) ? metricRuntimePayload(comp, widget) : undefined"
                      :presentation="runtimePresentation(comp, widget)"
                      @chart-click="(payload) => handleChartClick(comp, payload.params, payload.row)"
                    >
                    <template #overlay>
                      <button
                        v-if="!isMetricCard(comp) && chartHasData(comp)"
                        type="button"
                        class="portal-chart-detail-button"
                        :aria-label="`查看${chartTitle(comp)}明细`"
                        @click.stop="(event) => openChartFocus(comp, event)"
                      >
                        <TableOutlined aria-hidden="true" />
                        <span>明细</span>
                      </button>
                    </template>
                    <template #footer>
                      <p v-if="chartHasData(comp)" class="portal-chart-adjacent-summary">
                        {{ chartDetailTable(comp).conclusion }}
                      </p>
                    </template>
                    <template #empty>
                      <a-empty class="widget-empty portal-widget-card__state" description="当前条件下暂无数据" />
                    </template>
                    </RuntimeChartRenderer>
                  </div>

                  <div
                    v-else-if="comp.innerType === 'text'"
                    class="text-component"
                    v-html="comp.richTextConfig?.content || '文本'"
                  ></div>

                  <div v-else-if="comp.innerType === 'picture'" class="picture-component">
                    <img
                      v-if="comp.pictureConfig?.src"
                      :src="comp.pictureConfig.src"
                      :style="{ objectFit: pictureFit(comp) }"
                    />
                    <a-empty v-else class="widget-empty" description="暂无图片" />
                  </div>

                  <div v-else-if="comp.innerType === 'filter'" class="filter-component">
                    <DashboardFilterRenderer
                      :component="comp"
                      :value="filterControlValue(comp)"
                      :options="filterRuntimeOptions(comp)"
                      :loading="filterOptionState(comp).loading"
                      :error="filterOptionState(comp).error"
                      @change="(value: unknown) => updateFilter(comp, value)"
                      @retry="() => retryPortalFilterOptions(comp)"
                    />
                  </div>

                  <div v-else class="decoration-component">
                    <span>{{ comp.label || comp.title || comp.innerType }}</span>
                  </div>
                </template>
              </DashboardCanvasPresentationRenderer>
              <a-empty
                v-if="currentComponents.length === 0"
                class="portal-state-card portal-empty-overlay"
                description="当前分页暂无组件"
              />
            </div>
          </main>
        </div>
      </template>

      <a-empty v-else description="看板不存在" />
      </a-spin>
    </div>
    <a-modal
      v-model:open="chartFocusOpen"
      class="portal-chart-focus-modal"
      width="960px"
      :title="null"
      :footer="null"
      :closable="false"
      :get-container="false"
      @cancel="closeChartFocus"
    >
      <section
        v-if="focusedChartDetail"
        class="portal-chart-focus-modal__content"
        aria-labelledby="portal-chart-focus-title"
      >
        <div class="portal-chart-focus-modal__header">
          <h2 id="portal-chart-focus-title" ref="focusTitleRef" tabindex="-1">
            {{ focusedChartTitle }}
          </h2>
          <button type="button" class="portal-chart-focus-modal__close" aria-label="关闭图表详情" @click="closeChartFocus">
            关闭
          </button>
        </div>
        <p id="portal-chart-detail-summary" class="portal-chart-focus-modal__summary">
          {{ focusedChartDetail.conclusion }}
        </p>
        <section id="portal-chart-detail-filters" class="portal-chart-focus-modal__filters" aria-label="筛选范围">
          <h3>筛选范围</h3>
          <ul v-if="focusedChartDetail.filterSummary.length">
            <li v-for="item in focusedChartDetail.filterSummary" :key="item">{{ item }}</li>
          </ul>
          <p v-else>当前未应用筛选条件。</p>
        </section>
        <a-table
          class="portal-chart-focus-modal__table"
          :data-source="focusedChartDetailRows"
          :columns="focusedChartDetailColumns"
          :pagination="{ pageSize: 12, size: 'small' }"
          :scroll="{ x: 'max-content', y: 420 }"
          size="small"
          row-key="__idx"
        />
      </section>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { message } from "ant-design-vue";
import {
  DownloadOutlined,
  StarOutlined,
  TableOutlined,
} from "@ant-design/icons-vue";
import { buildChartDataResult, migrateLegacyChartConfigToSpec } from "@sanqingqi/schemas";
import type { ChartDataResult, ChartDataSource, ChartSpec, ChartVisualSpec, DashboardChartOverrides, DashboardChartSourceRef, DashboardFilterOptionSource, QueryPlan } from "@sanqingqi/schemas";
import { buildChartDetailTable, type ChartDetailTable } from "@shared/chartDetailTable";
import { apiGet, apiGetRaw, apiPost } from "../../services/api";
import { apiErrorStatus, resourceStatusPath } from "@shared/apiError";
import { runBoundedAsyncPool } from "@shared/boundedAsyncPool";
import { canApplyResourceRequest } from "@shared/resourceRequestGuard";
import RuntimeChartRenderer from "@shared/components/RuntimeChartRenderer.vue";
import DashboardCanvasPresentationRenderer from "@shared/components/DashboardCanvasPresentationRenderer.vue";
import DashboardFilterRenderer from "@shared/components/DashboardFilterRenderer.vue";
import type { DashboardCanvasPresentationWidget } from "@shared/dashboardCanvasPresentation";
import { chartMeasuresForQuery } from "@shared/chartConfig";
import { resolveChartLabelVisibility } from "@shared/chartRuntimeOption";
import { mergeChartVisual } from "@shared/chartVisualConfig";
import { dashboardFilterValueKey, normalizeFilterOptionSource } from "@shared/dashboardFilterLinkage";
import { formatDashboardValue, resolveMetricDisplayParts } from "@shared/dashboardValueFormat";
import { resolveDashboardComponentRenderState } from "@shared/dashboardVisualState";
import { resolveDashboardChartType } from "@shared/dashboardComponentSemantics";
import { createRenderMetrics } from "@shared/renderMetrics";
import {
  resolvePortalFilterChips,
  type PortalFilterChip,
} from "@shared/dashboardPresentation";
import {
  metricDisplayNumber,
  normalizeMetricCardConfig,
  resolveMetricRowValue,
  resolveMetricConditionalStyle,
  solveMetricCardLayout,
  solveMetricTypography,
  type MetricCardItem,
  type MetricCardLayout,
} from "@shared/metricCard";
import {
  deriveDashboardComponentThemeRuntime,
  getDashboardTheme,
  isDashboardThemeRuntimeSnapshot,
  resolveDashboardComponentSurface,
  resolveDashboardThemeRuntime,
  resolveDashboardThemeSnapshot,
  type DashboardVisualOverrides,
} from "@shared/dashboardThemes";
import {
  normalizeDashboardCanvasStyleForLayout,
  resolveDashboardLayoutThemeId,
  resolveDashboardLayoutMode,
} from "@shared/dashboardPreviewLayout";
import { visibleDashboardLayoutComponents } from "@shared/dashboardLayoutVariants";
import {
  acceptPortalDataResponse,
  enforcePortalPartialDataGuard,
  hasExactPortalComponentSet,
  parsePortalRevisionIdentity,
  portalDashboardDataComponentIds,
  portalThemeFromSnapshot,
  resolvePortalDataApplyPlan,
  resolvePortalPartialDataGuard,
  samePortalRevisionIdentity,
  usePortalRevisionSync,
  type PortalRevisionActivation,
  type PortalRevisionIdentity,
  type PortalRevisionResponse,
  type PortalRevisionState,
} from "../../composables/usePortalRevisionSync";
import {
  activeDrillLevel,
  defaultClickField,
  drillBreadcrumbItems,
  nextDrillState,
  trimDrillState,
  type ChartSelection,
  type DrillState,
} from "@shared/dashboardInteractions";
import {
  affectedRuntimeComponentIds,
  buildDashboardRuntimePayload,
  buildDashboardRuntimePayloadForAllPages,
  chartSelectionChangeComponentIds,
  dashboardFilterRefreshDebounceMs,
  dashboardRuntimeFingerprint,
  DashboardRequestCoordinator,
  planDashboardRefresh,
  toggleActiveChartSelection,
  type DashboardComponentRequestToken,
  type DashboardRuntimeChange,
  type DashboardRefreshReason,
} from "@shared/dashboardRuntime";

const route = useRoute();
const router = useRouter();

interface CanvasStyle {
  width: number;
  height: number;
  scale: number;
  backgroundColor: string;
  backgroundImage: string | null;
  backgroundFit?: 'cover' | 'contain' | 'fill';
  backgroundPosition?: string;
  backgroundImageHeight?: number | null;
  backgroundOverlay?: string | null;
  grid: number;
  themeId?: string;
  themeVersion?: number;
  layoutMode?: "commandScreen" | "business";
  dashboardVisualOverrides?: DashboardVisualOverrides;
}

interface DashboardPage {
  id: string;
  name: string;
  order: number;
}

interface ComponentStyle {
  opacity?: number;
  borderRadius?: number;
  borderWidth?: number;
  borderStyle?: string;
  borderColor?: string;
  backgroundColor?: string;
  backgroundImage?: string | null;
  boxShadow?: string;
  color?: string;
}

type ChartFieldConfig = string | {
  field: string;
  displayName?: string;
  aggregation?: string;
  metricKind?: "value" | "ratio";
  numeratorField?: string;
  denominatorField?: string;
  numeratorAggregation?: string;
  denominatorAggregation?: string;
  ratioMultiplier?: number;
  color?: string;
  colorOpacity?: number;
  unit?: string;
  unitSuffix?: string;
  decimalPlaces?: number;
  conditionalRules?: MetricCardItem["conditionalRules"];
};

interface ChartViewConfig {
  chartType?: string;
  title?: string;
  xField?: string[];
  yFields?: ChartFieldConfig[];
  metricItems?: MetricCardItem[];
  metricCardLayout?: MetricCardLayout;
  barMeasures?: ChartFieldConfig[];
  lineMeasures?: ChartFieldConfig[];
  tableFields?: string[];
  showLabel?: boolean;
  lineSmooth?: boolean;
  barGap?: string;
  barCategoryGap?: string;
  labelPosition?: string;
  xAxisName?: string;
  leftYAxisName?: string;
  rightYAxisName?: string;
  valueUnit?: string;
  valuePrefix?: string;
  valueSuffix?: string;
  decimalPlaces?: number;
  subtitle?: string;
  maxValue?: number | null;
  gaugeDisplayMode?: "value" | "percent" | "both";
  gaugePercentLabel?: string;
  analysisTableId?: string;
  customStyle?: Record<string, unknown>;
  sourceRef?: DashboardChartSourceRef;
  sourceRevision?: string;
  sourceFingerprint?: string;
  chartSpecSnapshot?: ChartSpec;
  queryPlan?: QueryPlan;
  queryPlanSnapshot?: QueryPlan;
  dashboardOverrides?: DashboardChartOverrides;
  dashboardVisualOverrides?: Record<string, unknown>;
  datasetId?: string;
  inputNodeId?: string;
  chartInputNodeId?: string;
  sourceTableName?: string;
  chartSpec?: ChartSpec;
  clickLinkage?: {
    enabled: boolean;
    sourceField?: string;
    mode: "single";
    targets: Array<{ componentId: string; targetField: string }>;
  };
  drilldown?: {
    enabled: boolean;
    levels: Array<{
      field: string;
      label: string;
      granularity?: "none" | "year" | "quarter" | "month" | "day";
    }>;
  };
}

interface FilterConfig {
  filterType: "dateRange" | "select" | "input" | "checkbox";
  field: string;
  title: string;
  defaultValue?: unknown;
  contextKey?: string;
  options?: Array<{ label: string; value: unknown }>;
  optionSource?: DashboardFilterOptionSource;
  fieldMapping?: Record<string, string>;
  targetMappings?: Array<{
    componentId: string;
    field: string;
    sourceType?: "analysis" | "dataset";
    sourceId?: string;
    status?: "ok" | "missing";
  }>;
  linkageTargets?: string[];
}

interface EditorComponent {
  id: string;
  componentCode?: string;
  componentType?: string;
  innerType: string;
  label?: string;
  title?: string;
  x: number;
  y: number;
  sizeX: number;
  sizeY: number;
  pageId?: string;
  style?: ComponentStyle;
  attr?: { isShow?: boolean; isLock?: boolean };
  commonBackground?: Record<string, unknown>;
  viewConfig?: ChartViewConfig;
  previewData?: ComponentDataItem | null;
  filterConfig?: FilterConfig;
  richTextConfig?: { content?: string };
  pictureConfig?: { src?: string; fit?: string };
}

interface DashboardDetail {
  dashboardId: string;
  publishRevision?: string;
  dashboardConfigRevision?: string;
  dataRevision?: string;
  permissionRevision?: string;
  presentationPolicyVersion?: string;
  presentationPolicyFingerprint?: string;
  themeSnapshot?: unknown;
  themeFingerprint?: string;
  dashboardName: string;
  dashboardCode: string;
  description: string | null;
  categoryName: string;
  isFavorite: boolean;
  updatedAt: string;
  dataUpdatedAt: string;
  canvasStyle?: Partial<CanvasStyle> | null;
  pages?: DashboardPage[];
  currentPageId?: string;
  filters: Array<Record<string, unknown>>;
  components: EditorComponent[];
  allowExport: boolean;
}

interface DashboardData {
  dashboardId: string;
  publishRevision?: string;
  dashboardConfigRevision?: string;
  dataRevision?: string;
  permissionRevision?: string;
  presentationPolicyVersion?: string;
  presentationPolicyFingerprint?: string;
  themeSnapshot?: unknown;
  themeFingerprint?: string;
  filters?: Record<string, unknown>;
  canvasStyle?: Partial<CanvasStyle> | null;
  pages?: DashboardPage[];
  currentPageId?: string;
  components: ComponentDataItem[];
}

type ComponentDataItem = Partial<ChartDataResult> & {
  id?: string;
  componentCode: string;
  componentId?: string;
  componentType?: string;
  title?: string;
  total?: number;
  error?: string;
  columns?: Array<{ key: string; title: string; dataIndex?: string }>;
  fieldDisplayNames?: Record<string, string>;
  filters?: Record<string, unknown>;
  dataUpdatedAt?: string;
  qualityWarnings?: string[];
  sourceRef?: DashboardChartSourceRef;
  sourceFingerprint?: string;
  chartSpecSnapshot?: ChartSpec;
  queryPlanSnapshot?: QueryPlan;
  dashboardOverrides?: DashboardChartOverrides;
};

const defaultCanvasStyle: CanvasStyle = {
  width: 1920,
  height: 1080,
  scale: 1,
  backgroundColor: "#f0f2f5",
  backgroundImage: null,
  grid: 10,
};

const loading = ref(true);
const error = ref(false);
const dashboard = ref<DashboardDetail | null>(null);
const componentData = ref<DashboardData | null>(null);
const exporting = ref(false);
const filterValues = ref<Record<string, unknown>>({});
type PortalFilterOptionState = {
  options: Array<{ label: string; value: unknown }>;
  loading: boolean;
  error: string;
  revisionKey: string;
};
const filterOptionStates = ref<Record<string, PortalFilterOptionState>>({});
let filterOptionLoadGeneration = 0;
const PORTAL_FILTER_OPTION_CONCURRENCY = 3;
type PortalReadingMode = 'adaptive' | 'authored';
const portalReadingMode = ref<PortalReadingMode>('adaptive');
const portalReadingModeOptions = [
  { label: '适应阅读', value: 'adaptive' },
  { label: '原始布局', value: 'authored' },
];
const portalCanvasLayoutMode = computed(() => portalReadingMode.value === 'adaptive' ? 'adaptive' : 'canvas');
const portalCanvasFraming = computed(() => portalReadingMode.value === 'authored' ? 'authored' : 'optimize');
const portalCanvasScaleOverride = computed(() => portalReadingMode.value === 'authored' ? 1 : null);
const previewBodyRef = ref<HTMLElement | null>(null);
const previewBodySize = ref({ width: 1440, height: 760 });
const refreshingComponentIds = ref(new Set<string>());
const refreshingVersions = new Map<string, number>();
let previewResizeObserver: ResizeObserver | null = null;
const components = ref<EditorComponent[]>([]);
const pages = ref<DashboardPage[]>([{ id: "page_1", name: "页面1", order: 1 }]);
const currentPageId = ref("page_1");
const canvasStyleConfig = ref<CanvasStyle>({ ...defaultCanvasStyle });
const currentPublishRevision = ref<string | null>(null);
const currentDataRevision = ref<string | null>(null);
const currentPermissionRevision = ref<string | null>(null);
const PORTAL_CANVAS_FIT_PADDING = 8;
const transparentReadingComponentKinds = new Set(["metricCard", "filter"]);
const portalThemeRuntime = computed(() => resolveDashboardThemeRuntime({
  layoutMode: portalLayoutMode.value,
  themeId: canvasStyleConfig.value.themeId,
  themeSnapshot: dashboard.value?.themeSnapshot,
  dashboardOverrides: canvasStyleConfig.value.dashboardVisualOverrides,
}));
const portalRenderTokens = computed(() => portalThemeRuntime.value.tokens);
const dashboardTheme = computed(() => portalThemeFromSnapshot(portalRenderTokens.value, getDashboardTheme(canvasStyleConfig.value.themeId)));
const portalTokenStyle = computed(() => ({
  '--portal-surface-canvas': portalRenderTokens.value.canvas.background,
  '--portal-surface-component': portalRenderTokens.value.surface.component,
  '--portal-surface-plot': portalRenderTokens.value.surface.plot,
  '--portal-text-primary': dashboardTheme.value.text.primary,
  '--portal-text-secondary': dashboardTheme.value.text.secondary,
  '--portal-border-subtle': portalRenderTokens.value.border.subtle,
  '--portal-state-selected-surface': portalRenderTokens.value.state.selectedSurface,
  '--portal-state-refreshing-surface': portalRenderTokens.value.state.refreshingSurface,
  '--portal-state-accent': portalRenderTokens.value.state.accent,
  '--portal-focus-ring': portalRenderTokens.value.focus.ring,
  '--portal-table-header-surface': portalRenderTokens.value.table.headerBackground,
  '--portal-table-row-surface': portalRenderTokens.value.table.rowBackground,
  '--portal-table-zebra-surface': portalRenderTokens.value.table.zebraBackground,
  '--portal-table-border': portalRenderTokens.value.table.border,
  '--portal-table-text': dashboardTheme.value.text.primary,
  '--portal-table-pagination-surface': portalRenderTokens.value.table.zebraBackground,
  '--portal-filter-control-height': dashboardTheme.value.mode === "dark" ? "36px" : "38px",
  '--portal-filter-control-surface': portalRenderTokens.value.surface.component,
  '--portal-filter-control-border': portalRenderTokens.value.border.subtle,
  '--portal-filter-control-text': dashboardTheme.value.text.primary,
  '--portal-page-active-surface': portalRenderTokens.value.state.selectedSurface,
  '--portal-page-inactive-surface': portalRenderTokens.value.surface.component,
  '--portal-page-active-text': portalRenderTokens.value.state.accent,
  '--portal-page-inactive-text': dashboardTheme.value.text.secondary,
  '--portal-ui-font-size': '14px',
  '--portal-chart-font-size': '12px',
}));
const chartSelections = ref<Record<string, ChartSelection | undefined>>({});
const drillStates = ref<Record<string, DrillState | undefined>>({});
const chartFocusOpen = ref(false);
const focusedChart = ref<EditorComponent | null>(null);
const focusTitleRef = ref<HTMLElement | null>(null);
const restoreChartFocusTrigger = ref<HTMLElement | null>(null);
const MIN_REFRESH_FEEDBACK_MS = 180;
const requestCoordinator = new DashboardRequestCoordinator();
let dashboardRouteGeneration = 0;
let dashboardViewActive = true;
let suppressCommittedPageRefresh = false;
let filterRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let interactionRefreshQueued = false;
let interactionRefreshGeneration = 0;
let pendingFilterChanges: DashboardRuntimeChange[] = [];
let pendingInteractionChanges: DashboardRuntimeChange[] = [];
const portalRevisionSync = usePortalRevisionSync({
  fetchRevision: fetchPortalRevisionSnapshot,
  onReload: (revision) => reloadProtectedPortalDashboard(revision),
  onRefreshData: async (revision) => {
    const id = route.params.id as string;
    if (!id) throw new Error("看板标识缺失");
    const componentIds = portalDashboardDataComponentIds(activeLayoutComponents.value);
    if (componentIds.length === 0) return revision;
    return fetchComponentData(id, buildAllPagesRuntimePayload(componentIds, "dataRevision"), true, {
      rethrow: true,
      expectedRevision: revision,
      deferApply: true,
    });
  },
  onRevalidatePermission: (revision) => revalidateProtectedPortalDashboard(revision),
  onCommit: (state) => updatePortalRevisionRefs(state.revision),
});

const currentPageIndex = computed(() => {
  const index = pages.value.findIndex((page) => page.id === currentPageId.value);
  return index >= 0 ? index : 0;
});
const portalLayoutMode = computed(() => resolveDashboardLayoutMode(canvasStyleConfig.value));
const dashboardLayoutClass = computed(() => ['dashboard-layout', `dashboard-layout--${portalLayoutMode.value}`]);
const activeLayoutComponents = computed(() => visibleDashboardLayoutComponents(components.value));

const currentComponents = computed(() =>
  activeLayoutComponents.value.filter((component) => (component.pageId || pages.value[0]?.id || "page_1") === currentPageId.value)
);
const hasActiveInteractions = computed(() => {
  const payload = buildRuntimePayload();
  return Object.keys(payload.interactionFilters || {}).length > 0 || Object.keys(payload.drillStates || {}).length > 0;
});
const activeInteractionSources = computed(() => {
  const ids = new Set<string>();
  Object.entries(chartSelections.value).forEach(([componentId, selection]) => {
    if (selection) ids.add(componentId);
  });
  Object.entries(drillStates.value).forEach(([componentId, state]) => {
    if (state && (state.levelIndex > 0 || state.path.length > 0)) ids.add(componentId);
  });
  return [...ids].map((id) => {
    const component = activeLayoutComponents.value.find((item) => item.id === id || item.componentCode === id);
    return { id, label: component?.viewConfig?.title || component?.label || id };
  });
});

const portalFilterChips = computed<PortalFilterChip[]>(() => {
  const filterComponents = currentComponents.value.filter((component) => component.innerType === "filter");
  const filters = filterComponents.map((component) => ({
    id: component.id,
    label: component.filterConfig?.title || component.label || "筛选器",
    value: filterControlValue(component),
  }));
  const interactions = activeInteractionSources.value.map((source) => ({
    id: source.id,
    label: source.label,
  }));
  return resolvePortalFilterChips({ filters, interactions });
});

const publishedThemeCanvas = computed(() =>
  isDashboardThemeRuntimeSnapshot(dashboard.value?.themeSnapshot)
    ? portalThemeRuntime.value.canvas
    : null,
);
const portalCanvasAppearance = computed(() => ({
  backgroundColor: publishedThemeCanvas.value?.backgroundColor
    || canvasStyleConfig.value.backgroundColor
    || portalRenderTokens.value.canvas.background,
  backgroundImage: publishedThemeCanvas.value
    ? publishedThemeCanvas.value.backgroundImage
    : canvasStyleConfig.value.backgroundImage,
  backgroundFit: publishedThemeCanvas.value?.backgroundFit || canvasStyleConfig.value.backgroundFit || "cover",
  backgroundPosition: publishedThemeCanvas.value?.backgroundPosition || canvasStyleConfig.value.backgroundPosition || "center",
  backgroundOverlay: publishedThemeCanvas.value
    ? publishedThemeCanvas.value.backgroundOverlay
    : canvasStyleConfig.value.backgroundOverlay,
}));
const rendererCanvasStyle = computed(() => ({
  ...canvasStyleConfig.value,
  ...portalCanvasAppearance.value,
}));
const readingComponentMap = computed(() => new Map(currentComponents.value.map((component) => [component.id, component])));
const focusedChartTitle = computed(() => focusedChart.value ? chartTitle(focusedChart.value) : "图表明细");
const focusedChartDetail = computed<ChartDetailTable | null>(() =>
  focusedChart.value ? chartDetailTable(focusedChart.value) : null,
);
const focusedChartDetailRows = computed(() =>
  (focusedChartDetail.value?.rows || []).map((row, index) => ({ ...row, __idx: index })),
);
const focusedChartDetailColumns = computed(() =>
  (focusedChartDetail.value?.columns || []).map((column) => ({
    ...column,
    width: 140,
  })),
);

function componentVisualOverrides(comp: EditorComponent) {
  return (comp as any).dashboardVisualOverrides || (comp.viewConfig as any)?.dashboardVisualOverrides;
}

function componentTheme(comp: EditorComponent) {
  return deriveDashboardComponentThemeRuntime(
    portalThemeRuntime.value,
    componentVisualOverrides(comp),
  );
}

function componentTokens(comp: EditorComponent) {
  return componentTheme(comp).tokens;
}

function asEditorComponent(component: unknown): EditorComponent {
  return component as EditorComponent;
}

function normalizePages(rawPages: DashboardPage[] | undefined): DashboardPage[] {
  if (!Array.isArray(rawPages) || rawPages.length === 0) return [{ id: "page_1", name: "页面1", order: 1 }];
  return rawPages
    .map((page, index) => ({
      id: page.id || `page_${index + 1}`,
      name: page.name || `页面${index + 1}`,
      order: page.order || index + 1,
    }))
    .sort((a, b) => a.order - b.order);
}

function mergeCanvasStyle(raw: Partial<CanvasStyle> | null | undefined): CanvasStyle {
  return normalizeDashboardCanvasStyleForLayout({
    ...defaultCanvasStyle,
    ...(raw || {}),
    width: Number(raw?.width || defaultCanvasStyle.width),
    height: Number(raw?.height || defaultCanvasStyle.height),
    grid: Number(raw?.grid || defaultCanvasStyle.grid),
  }) as CanvasStyle;
}

function detailThemeSnapshot(detail: DashboardDetail): unknown {
  if (isDashboardThemeRuntimeSnapshot(detail.themeSnapshot)) return detail.themeSnapshot;
  const canvasStyle = mergeCanvasStyle(detail.canvasStyle);
  const layoutThemeId = resolveDashboardLayoutThemeId(canvasStyle);
  const snapshotId = String(
    detail.themeSnapshot &&
    typeof detail.themeSnapshot === "object" &&
    "id" in detail.themeSnapshot
      ? (detail.themeSnapshot as { id?: unknown }).id || ""
      : "",
  ).trim();
  const layoutThemeIds = new Set(["commerce-command-dark", "business-management-light"]);
  const legacySnapshotIds = new Set(["", "clean-light", "platform-operations-light"]);
  if (!detail.themeSnapshot || (layoutThemeIds.has(layoutThemeId) && legacySnapshotIds.has(snapshotId))) {
    return resolveDashboardThemeSnapshot({ themeId: layoutThemeId });
  }
  return detail.themeSnapshot;
}

function chartDataSourceFor(comp: EditorComponent): ChartDataSource {
  const viewConfig = comp.viewConfig || {};
  const sourceRef = viewConfig.sourceRef;
  if (sourceRef?.kind === "analysisChart") {
    return {
      kind: "analysis",
      analysisTableId: sourceRef.analysisTableId,
      inputNodeId: String(viewConfig.inputNodeId || viewConfig.chartInputNodeId || "").trim() || undefined,
      datasetId: String(viewConfig.datasetId || "").trim() || undefined,
    };
  }
  const analysisTableId = String(viewConfig.analysisTableId || "").trim();
  if (analysisTableId) {
    return {
      kind: "analysis",
      analysisTableId,
      inputNodeId: String(viewConfig.inputNodeId || viewConfig.chartInputNodeId || "").trim() || undefined,
      datasetId: String(viewConfig.datasetId || "").trim() || undefined,
    };
  }
  return {
    kind: "dataset",
    datasetId: String(viewConfig.datasetId || "").trim(),
    tableName: String(viewConfig.sourceTableName || "").trim() || undefined,
  };
}

function hasOwn(source: Record<string, unknown>, key: string) {
  return Object.prototype.hasOwnProperty.call(source, key);
}

function visualOverridesFromCurrentViewConfig(viewConfig: Record<string, unknown>): Partial<ChartVisualSpec> {
  const visual: Partial<ChartVisualSpec> = {};
  if (hasOwn(viewConfig, "showLabel")) {
    const visible = resolveChartLabelVisibility(viewConfig.showLabel);
    visual.showLabel = visible;
    visual.label = { ...(visual.label || {}), visible };
  }
  if (hasOwn(viewConfig, "labelPosition")) {
    const position = String(viewConfig.labelPosition || "").trim();
    if (position) {
      visual.labelPosition = position;
      visual.label = { ...(visual.label || {}), position };
    }
  }
  if (hasOwn(viewConfig, "showGridLines")) {
    const showGrid = viewConfig.showGridLines !== false;
    visual.showGridLines = showGrid;
    visual.axis = { ...(visual.axis || {}), showGrid };
  }
  if (hasOwn(viewConfig, "softenAxisLines")) {
    const softenAxis = viewConfig.softenAxisLines !== false;
    visual.softenAxisLines = softenAxis;
    visual.axis = { ...(visual.axis || {}), softenAxis };
  }
  if (hasOwn(viewConfig, "roundedBars")) visual.roundedBars = viewConfig.roundedBars !== false;
  if (hasOwn(viewConfig, "barRadius")) {
    const radius = Number(viewConfig.barRadius);
    if (Number.isFinite(radius)) visual.bar = { ...(visual.bar || {}), radius };
  }
  if (hasOwn(viewConfig, "lineSmooth")) {
    const smooth = viewConfig.lineSmooth !== false;
    visual.lineSmooth = smooth;
    visual.line = { ...(visual.line || {}), smooth };
  }
  if (hasOwn(viewConfig, "gaugeDisplayMode")) visual.gaugeDisplayMode = String(viewConfig.gaugeDisplayMode || "");
  if (hasOwn(viewConfig, "gaugePercentLabel")) visual.gaugePercentLabel = String(viewConfig.gaugePercentLabel || "");
  return visual;
}

function resolveRuntimeChartTitle(
  comp: EditorComponent,
  viewConfig: Record<string, unknown>,
  existing: ChartSpec,
  migrated: ChartSpec,
): string | undefined {
  const dashboardOverrides = viewConfig.dashboardOverrides && typeof viewConfig.dashboardOverrides === "object"
    ? viewConfig.dashboardOverrides as Record<string, unknown>
    : {};
  const title = String(
    dashboardOverrides.titleOverride ||
    viewConfig.title ||
    comp.label ||
    comp.title ||
    existing.title ||
    migrated.title ||
    "",
  ).trim();
  return title || undefined;
}

function chartSpecFor(comp: EditorComponent): ChartSpec {
  const viewConfig = (comp.viewConfig || {}) as ChartViewConfig & Record<string, unknown>;
  const migrated = migrateLegacyChartConfigToSpec({
    chartId: comp.id,
    viewConfig: {
      ...viewConfig,
      chartType: chartType(comp),
      title: viewConfig.title || comp.label || comp.title,
    },
    dataSource: chartDataSourceFor(comp),
  });
  const snapshot = viewConfig.chartSpecSnapshot?.version === 2 ? viewConfig.chartSpecSnapshot : undefined;
  const existing = snapshot ?? (viewConfig.chartSpec?.version === 2 ? viewConfig.chartSpec : migrated);
  const dashboardOverrides = viewConfig.dashboardOverrides;
  const overrideVisual = dashboardOverrides?.visual || {};
  const dimensions = currentXFields(comp).map((field) => ({ id: field, field }));
  const currentViewConfigVisual = visualOverridesFromCurrentViewConfig(viewConfig);
  return {
    ...existing,
    id: comp.id,
    title: resolveRuntimeChartTitle(comp, viewConfig, existing, migrated),
    chartType: chartType(comp) as ChartSpec["chartType"],
    dataSource: chartDataSourceFor(comp),
    dimensions,
    encodings: { ...existing.encodings, x: dimensions.map((dimension) => dimension.id) },
    visual: mergeChartVisual(
      migrated.visual,
      existing.visual,
      currentViewConfigVisual,
      overrideVisual,
    ),
    interaction: { ...migrated.interaction, ...existing.interaction },
  };
}

function normalizeChartDataResult(
  comp: EditorComponent,
  input: ComponentDataItem,
): ComponentDataItem & ChartDataResult {
  const spec = chartSpecFor(comp);
  const inputRows = Array.isArray(input.rows) ? input.rows : [];
  const inputSeries = Array.isArray(input.series) ? input.series : [];
  const inputCategories = Array.isArray(input.categories) ? input.categories : [];
  let rows = inputRows;
  if (rows.length === 0 && (inputSeries.length > 0 || inputCategories.length > 0)) {
    const rowCount = Math.max(
      inputCategories.length,
      ...inputSeries.map((series) => Array.isArray(series.data) ? series.data.length : 0),
    );
    rows = Array.from({ length: rowCount }, (_, index) => {
      const row: Record<string, unknown> = {};
      const dimensionField = spec.dimensions[0]?.field;
      if (dimensionField && inputCategories[index] !== undefined) row[dimensionField] = inputCategories[index];
      spec.measures.forEach((measure, measureIndex) => {
        const matchedSeries = inputSeries.find((series) => series.name === measure.id) || inputSeries[measureIndex];
        const value = matchedSeries?.data?.[index];
        if (value === undefined || value === null) return;
        row[measure.id] = value;
        if (measure.kind === "value") row[measure.field] = value;
      });
      return row;
    });
  }
  const normalized = buildChartDataResult(spec, rows, {
    sourceFingerprint: input.sourceFingerprint,
  });
  const explicitState = String(input.state || "");
  const state = ["query-error", "stale-data", "invalid-config"].includes(explicitState)
    ? explicitState as ChartDataResult["state"]
    : input.error
      ? "query-error"
      : normalized.state;
  const diagnostics = Array.isArray(input.diagnostics)
    ? input.diagnostics
    : input.error
      ? [{ chartId: spec.id, code: "QUERY_ERROR", message: input.error }]
      : normalized.diagnostics;
  return {
    ...input,
    ...normalized,
    state,
    diagnostics,
  };
}

function normalizeComponents(
  rawComponents: EditorComponent[] | undefined,
  firstPageId: string,
  previewComponents: ComponentDataItem[] = [],
): EditorComponent[] {
  const previewMap = new Map<string, ComponentDataItem>();
  previewComponents.forEach((item) => {
    [item.id, item.componentCode, item.componentId].filter(Boolean).forEach((key) => previewMap.set(String(key), item));
  });

  const normalized = (rawComponents || []).map((component, index) => {
    const id = String(component.id || component.componentCode || `component_${index + 1}`);
    const normalizedComponent: EditorComponent = {
      ...component,
      id,
      innerType: component.innerType || component.componentType || "chart",
      label: component.label || component.title || component.viewConfig?.title || `组件${index + 1}`,
      x: Number(component.x ?? 2),
      y: Number(component.y ?? 2),
      sizeX: Number(component.sizeX ?? 36),
      sizeY: Number(component.sizeY ?? 18),
      pageId: component.pageId || firstPageId,
      style: component.style || {},
      previewData: null,
    };
    const previewData = previewMap.get(id) || previewMap.get(String(component.componentCode || ""));
    normalizedComponent.previewData = previewData
      ? normalizeChartDataResult(normalizedComponent, previewData)
      : null;
    return normalizedComponent;
  });
  return normalized;
}

function mergePreviewComponents(previewComponents: ComponentDataItem[]) {
  const previewMap = new Map<string, ComponentDataItem>();
  previewComponents.forEach((item) => {
    [item.id, item.componentCode, item.componentId].filter(Boolean).forEach((key) => previewMap.set(String(key), item));
  });
  components.value = components.value.map((component) => ({
    ...component,
    previewData: (() => {
      const previewData = previewMap.get(component.id) || previewMap.get(String(component.componentCode || ""));
      return previewData ? normalizeChartDataResult(component, previewData) : component.previewData || null;
    })(),
  }));
}

function mergeComponentDataItems(
  previous: ComponentDataItem[] | undefined,
  nextItems: ComponentDataItem[] | undefined,
): ComponentDataItem[] {
  const itemById = new Map<string, ComponentDataItem>();
  (previous || []).forEach((item) => {
    const id = String(item.id || item.componentCode || item.componentId || '').trim();
    if (id) itemById.set(id, item);
  });
  (nextItems || []).forEach((item) => {
    const id = String(item.id || item.componentCode || item.componentId || '').trim();
    if (id) itemById.set(id, item);
  });
  return [...itemById.values()];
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

function componentForReadingItem(id: string): EditorComponent {
  return readingComponentMap.value.get(id) as EditorComponent;
}

function readingWidgetClass(component: unknown) {
  const comp = asEditorComponent(component);
  const kind = comp.innerType || comp.componentType || "unknown";
  return `portal-widget-card portal-widget-card--${kind}`;
}

function readingWidgetStyle(component: unknown): Record<string, string | number> {
  const comp = asEditorComponent(component);
  const theme = componentTheme(comp);
  const tokens = theme.tokens;
  const style = comp.style || {};
  const transparentSurface = transparentReadingComponentKinds.has(comp.innerType);
  const surface = resolveDashboardComponentSurface({
    componentKind: comp.innerType,
    chartType: chartType(comp),
    themeRuntime: theme,
    dashboardVisualOverrides: componentVisualOverrides(comp),
    borderStyle: style.borderStyle ?? "solid",
  });
  const nextStyle: Record<string, string | number> = {
    opacity: style.opacity ?? 1,
    borderRadius: `${theme.component.radius}px`,
    border: surface.border,
    backgroundColor: transparentReadingComponentKinds.has(comp.innerType) ? "transparent" : surface.backgroundColor,
    color: style.color || tokens.text.primary,
    boxShadow: transparentSurface ? "none" : surface.boxShadow,
    backgroundSize: "cover",
    "--portal-surface-canvas": tokens.canvas.background,
    "--portal-surface-component": tokens.surface.component,
    "--portal-surface-plot": tokens.surface.plot,
    "--portal-text-primary": tokens.text.primary,
    "--portal-text-secondary": tokens.text.secondary,
    "--portal-border-subtle": tokens.border.subtle,
    "--portal-state-selected-surface": tokens.state.selectedSurface,
    "--portal-state-refreshing-surface": tokens.state.refreshingSurface,
    "--portal-state-accent": tokens.state.accent,
    "--portal-focus-ring": tokens.focus.ring,
  };
  if (style.backgroundImage) nextStyle.backgroundImage = `url(${style.backgroundImage})`;
  return nextStyle;
}

function pictureFit(comp: EditorComponent) {
  const fit = comp.pictureConfig?.fit;
  return fit === "contain" || fit === "cover" || fit === "fill" || fit === "none" || fit === "scale-down"
    ? fit
    : "cover";
}

function refreshPreviewBodySize() {
  const body = previewBodyRef.value;
  if (!body) return;
  previewBodySize.value = { width: body.clientWidth, height: body.clientHeight };
}

function formatDate(d: string): string {
  try {
    return new Date(d).toLocaleDateString("zh-CN");
  } catch {
    return d;
  }
}

function formatCategoryLabel(value: unknown): string {
  if (value === null || value === undefined) return "";
  const raw = String(value).trim();
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}(?:[T\s]|$)/.test(raw) || raw.includes("GMT")) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
    }
  }
  return raw;
}

function isChartLike(comp: EditorComponent) {
  return comp.innerType === "chart" || comp.innerType === "metricCard";
}

function chartTitle(comp: EditorComponent) {
  return comp.viewConfig?.title || comp.label || comp.title || "图表";
}

function chartType(comp: EditorComponent) {
  return resolveDashboardChartType({
    innerType: comp.innerType,
    viewConfig: comp.viewConfig,
  });
}

function isTableChart(comp: EditorComponent) {
  return chartType(comp) === "table";
}

function isMetricCard(comp: EditorComponent) {
  return comp.innerType === "metricCard" || chartType(comp) === "metricCard";
}

function dataFor(comp: EditorComponent): (ComponentDataItem & ChartDataResult) | null {
  return comp.previewData as (ComponentDataItem & ChartDataResult) || null;
}

function drillStateFor(comp: EditorComponent) {
  return drillStates.value[comp.id];
}

function activeDrillFieldFor(comp: EditorComponent) {
  return activeDrillLevel(comp as any, drillStateFor(comp))?.field || "";
}

function currentXFields(comp: EditorComponent) {
  const drillField = activeDrillFieldFor(comp);
  if (drillField) return [drillField];
  const raw = comp.viewConfig?.xField || [];
  return Array.isArray(raw) ? raw : [raw].filter(Boolean);
}

function drillBreadcrumbs(comp: EditorComponent) {
  return drillBreadcrumbItems(comp as any, drillStateFor(comp));
}

function selectionFor(comp: EditorComponent) {
  return chartSelections.value[comp.id];
}

function yFieldConfigs(comp: EditorComponent) {
  return chartMeasuresForQuery((comp.viewConfig || {}) as any);
}

function getSeriesColor(comp: EditorComponent, fieldName: string) {
  const match = yFieldConfigs(comp).find((field) => field.field === fieldName);
  return match?.color || "#1677ff";
}

function chartHasData(comp: EditorComponent) {
  const data = dataFor(comp);
  return Boolean(
    data &&
    (data.state === "ready" || data.state === "stale-data") &&
    (data.series.length > 0 || data.rows.length > 0),
  );
}

function tableRows(comp: EditorComponent) {
  return chartDetailTable(comp).rows.map((row, index) => ({ ...row, __idx: index }));
}

function tableColumns(comp: EditorComponent) {
  return chartDetailTable(comp).columns.map((column) => ({
    ...column,
    width: 120,
  }));
}

function chartDetailFields(comp: EditorComponent) {
  const data = dataFor(comp);
  if (Array.isArray(data?.columns) && data.columns.length > 0) {
    return data.columns.map((column) => ({
      field: String(column.key || ("dataIndex" in column ? column.dataIndex : "") || ""),
      displayName: column.title,
    }));
  }
  const fieldDisplayNames = data?.fieldDisplayNames || {};
  const tableFields = comp.viewConfig?.tableFields || [];
  if (tableFields.length > 0) {
    return tableFields.map((field) => ({ field, displayName: fieldDisplayNames[field] || field }));
  }
  const spec = chartSpecFor(comp);
  return [
    ...spec.dimensions.map((dimension) => ({
      field: dimension.field,
      displayName: dimension.displayName || fieldDisplayNames[dimension.field],
    })),
    ...spec.measures.map((measure) => {
      const field = measure.kind === "value" ? measure.field : measure.id;
      return {
        field,
        displayName: measure.displayName || fieldDisplayNames[field],
      };
    }),
  ];
}

function chartDetailTable(comp: EditorComponent): ChartDetailTable {
  const data = dataFor(comp);
  return buildChartDetailTable({
    title: chartTitle(comp),
    rows: data?.rows || [],
    fields: chartDetailFields(comp),
    filters: data?.filters || componentData.value?.filters || {},
    dataUpdatedAt: data?.dataUpdatedAt || dashboard.value?.dataUpdatedAt,
    qualityWarnings: data?.qualityWarnings || [],
  });
}

function formatNumber(value: number, comp: EditorComponent, fieldName?: string) {
  const fieldConfig = fieldName ? yFieldConfigs(comp).find((field) => field.field === fieldName) : yFieldConfigs(comp)[0];
  return formatDashboardValue(value, comp.viewConfig || {}, fieldConfig);
}

function metricCardConfigFor(comp: EditorComponent) {
  return normalizeMetricCardConfig((comp.viewConfig || {}) as Record<string, unknown>);
}

function metricRenderMetrics(_comp: EditorComponent, widget: DashboardCanvasPresentationWidget) {
  return createRenderMetrics(widget.runtimeContainer, 1, window.devicePixelRatio || 1);
}

function metricRenderItems(comp: EditorComponent) {
  const data = dataFor(comp);
  return metricCardConfigFor(comp).metricItems.map((item, index) => {
    const seriesValue = data?.series?.[index]?.data?.[0];
    const rawValue = resolveMetricRowValue(data?.rows?.[0], item as any, seriesValue);
    const displayValue = metricDisplayNumber(rawValue, item);
    const conditional = resolveMetricConditionalStyle(displayValue, item.conditionalRules || []);
    const displayParts = resolveMetricDisplayParts(rawValue, comp.viewConfig || {}, item as any);
    return {
      id: item.id,
      label: item.displayName || item.field || comp.viewConfig?.title || comp.label || "指标",
      displayParts,
      ariaLabel: metricAccessibilityText(comp, item, displayParts.fullText),
      statusText: conditional.icon
        ? conditional.icon === "arrow-up"
          ? "↑"
          : conditional.icon === "arrow-down"
            ? "↓"
            : "—"
        : undefined,
    };
  });
}

function metricAccessibilityText(comp: EditorComponent, item: MetricCardItem, valueText: string) {
  const label = item.displayName || item.field || comp.viewConfig?.title || comp.label || "指标";
  const unitText = item.unitSuffix || item.unit || (String(valueText).includes("%") ? "%" : "无单位");
  const ratioLike = item.metricKind === "ratio" || String(item.aggregation || "").toUpperCase() === "RATIO";
  if (!ratioLike) return `${label}：${valueText}，显示单位：${unitText}`;
  const numerator = item.numeratorField || "未配置分子";
  const denominator = item.denominatorField || "未配置分母";
  const multiplier = Number.isFinite(Number(item.ratioMultiplier)) ? Number(item.ratioMultiplier) : 100;
  return `${label}：${valueText}，显示单位：${unitText}，口径：${numerator} 除以 ${denominator} 后乘以 ${multiplier}`;
}

function metricLayout(comp: EditorComponent, widget: DashboardCanvasPresentationWidget) {
  const config = metricCardConfigFor(comp);
  const tokens = componentTokens(comp);
  return solveMetricCardLayout({
    layout: config.requestedLayout,
    itemCount: config.metricItems.length,
    metrics: metricRenderMetrics(comp, widget),
    spacing: tokens.metric.itemGap,
    legacyMode: config.legacyMode,
  });
}

function metricTypography(comp: EditorComponent, widget: DashboardCanvasPresentationWidget) {
  const tokens = componentTokens(comp);
  const layout = metricLayout(comp, widget);
  return solveMetricTypography({
    metrics: metricRenderMetrics(comp, widget),
    layout,
    items: metricRenderItems(comp).map((item) => ({
      label: item.label,
      fullText: item.displayParts.fullText,
      unit: item.displayParts.unit,
      status: item.statusText,
    })),
    unitRatio: tokens.metric.unitRatio,
    measureText: ({ text, size }) => String(text || "").length * size * 0.56,
  });
}

function metricRenderState(comp: EditorComponent) {
  const data = dataFor(comp);
  return resolveDashboardComponentRenderState({
    configured: metricCardConfigFor(comp).metricItems.length > 0,
    pending: refreshingComponentIds.value.has(comp.id),
    refreshing: refreshingComponentIds.value.has(comp.id),
    rows: data?.rows || [],
    hasLastSuccess: Boolean(data && (data.rows.length > 0 || data.series.length > 0)),
    error: data?.state === "invalid-config" || data?.state === "query-error"
      ? {
          kind: data.state === "invalid-config" ? "invalidDefinition" : "query",
          code: data.diagnostics[0]?.code || "METRIC_RUNTIME_ERROR",
          message: data.diagnostics[0]?.message || "指标数据加载失败",
          retryable: data.state === "query-error",
        }
      : null,
  });
}

function metricRuntimePayload(comp: EditorComponent, widget: DashboardCanvasPresentationWidget) {
  return {
    items: metricRenderItems(comp),
    metrics: metricRenderMetrics(comp, widget),
    layout: metricLayout(comp, widget),
    typography: metricTypography(comp, widget),
  };
}

function componentRenderState(comp: EditorComponent) {
  const data = dataFor(comp);
  return resolveDashboardComponentRenderState({
    configured: isTableChart(comp) ? tableColumns(comp).length > 0 : yFieldConfigs(comp).length > 0,
    pending: refreshingComponentIds.value.has(comp.id),
    refreshing: refreshingComponentIds.value.has(comp.id),
    rows: tableRows(comp),
    hasLastSuccess: chartHasData(comp),
    error: data?.state === "invalid-config" || data?.state === "query-error"
      ? {
          kind: data.state === "invalid-config" ? "invalidDefinition" : "query",
          code: data.diagnostics[0]?.code || "CHART_RUNTIME_ERROR",
          message: data.diagnostics[0]?.message || "图表数据加载失败",
          retryable: data.state === "query-error",
        }
      : null,
  });
}

function runtimeChartResult(comp: EditorComponent): ComponentDataItem & ChartDataResult {
  const data = dataFor(comp);
  if (data) return data;
  return {
    ...buildChartDataResult(chartSpecFor(comp), []),
    state: "empty",
  } as ComponentDataItem & ChartDataResult;
}

function runtimeRenderState(comp: EditorComponent) {
  return isMetricCard(comp) ? metricRenderState(comp) : componentRenderState(comp);
}

function runtimeContainer(comp: EditorComponent, widget: DashboardCanvasPresentationWidget) {
  return {
    ...widget.runtimeContainer,
    role: isMetricCard(comp) ? "metric" : isTableChart(comp) ? "table" : "panel",
  } as const;
}

function runtimePresentation(_comp: EditorComponent, widget: DashboardCanvasPresentationWidget) {
  return widget.runtimePresentation;
}

function runtimeFormatValue(comp: EditorComponent) {
  return (value: number, measure: { field: string }) => formatNumber(value, comp, measure.field);
}

function isClickableChartType(type?: string) {
  return ["bar", "horizontalBar", "line", "combo", "pie"].includes(type || "");
}

function rowForChartEvent(comp: EditorComponent, params: any) {
  const index = Number(params?.dataIndex);
  if (!Number.isFinite(index) || index < 0) return null;
  const rows = dataFor(comp)?.rows || [];
  if (rows[index]) return rows[index];
  const row: Record<string, unknown> = {};
  const category = dataFor(comp)?.categories?.[index] ?? params?.name;
  const xField = currentXFields(comp)[0] || "__category";
  row[xField] = category;
  yFieldConfigs(comp).forEach((field, fieldIndex) => {
    const value = dataFor(comp)?.series?.[fieldIndex]?.data?.[index];
    if (value !== undefined && value !== null) row[field.field] = value;
  });
  return row;
}

function selectChartDataPoint(componentId: string, field: string, value: unknown) {
  const previousSelections = chartSelections.value;
  const nextSelections = toggleActiveChartSelection(previousSelections, componentId, field, value);
  chartSelections.value = nextSelections;
  return chartSelectionChangeComponentIds(previousSelections, nextSelections);
}

function drillChart(comp: EditorComponent, value: unknown) {
  const nextState = nextDrillState(comp as any, drillStateFor(comp), value);
  drillStates.value = { ...drillStates.value, [comp.id]: nextState };
}

function setDrillPathLength(componentId: string, pathLength: number) {
  drillStates.value = { ...drillStates.value, [componentId]: trimDrillState(drillStates.value[componentId], pathLength) };
  scheduleInteractionRefresh([{ kind: "drill", componentId }]);
}

function clearDashboardInteractions() {
  chartSelections.value = {};
  drillStates.value = {};
}

function clearScheduledRefreshes() {
  if (filterRefreshTimer) clearTimeout(filterRefreshTimer);
  filterRefreshTimer = null;
  interactionRefreshGeneration += 1;
  interactionRefreshQueued = false;
  pendingFilterChanges = [];
  pendingInteractionChanges = [];
}

function clearProtectedPortalState() {
  requestCoordinator.nextVersion();
  clearScheduledRefreshes();
  dashboard.value = null;
  componentData.value = null;
  components.value = [];
  pages.value = [{ id: "page_1", name: "页面1", order: 1 }];
  currentPageId.value = "page_1";
  canvasStyleConfig.value = { ...defaultCanvasStyle };
  filterValues.value = {};
  filterOptionLoadGeneration += 1;
  filterOptionStates.value = {};
  refreshingComponentIds.value = new Set();
  refreshingVersions.clear();
  clearDashboardInteractions();
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as { name?: string }).name === "AbortError");
}

function clearDashboardInteractionSource(componentId: string) {
  chartSelections.value = { ...chartSelections.value, [componentId]: undefined };
  drillStates.value = { ...drillStates.value, [componentId]: undefined };
}

function clearInteractions() {
  const componentIds = currentComponents.value
    .filter((component) => isChartLike(component))
    .map((component) => component.id);
  clearDashboardInteractions();
  handleFilterChange([], componentIds);
}

function clearInteractionSource(componentId: string) {
  const componentIds = affectedComponentIds([
    { kind: "selection", componentId },
    { kind: "drill", componentId },
  ]);
  clearDashboardInteractionSource(componentId);
  handleFilterChange([], componentIds.length ? componentIds : [componentId]);
}

function handleChartClick(comp: EditorComponent, params: unknown, runtimeRow?: Record<string, unknown> | null) {
  const vc = comp.viewConfig;
  if (!vc || !isClickableChartType(chartType(comp))) return;
  const row = arguments.length >= 3 ? runtimeRow : rowForChartEvent(comp, params);
  if (!row) return;
  const linkageField = vc.clickLinkage?.sourceField || activeDrillFieldFor(comp) || defaultClickField(comp as any);
  const drillField = activeDrillFieldFor(comp) || defaultClickField(comp as any);
  const valueField = linkageField || drillField;
  const value = valueField
    ? (Object.prototype.hasOwnProperty.call(row, valueField) ? row[valueField] : (params as any)?.name)
    : (params as any)?.name;
  if (value === undefined || value === "") return;
  const changes: DashboardRuntimeChange[] = [];
  if (vc.clickLinkage?.enabled && linkageField) {
    changes.push(
      ...selectChartDataPoint(comp.id, linkageField, value)
        .map((componentId) => ({ kind: "selection" as const, componentId })),
    );
  }
  if (vc.drilldown?.enabled && drillField) {
    drillChart(comp, row[drillField] ?? value);
  }
  if (vc.drilldown?.enabled && drillField) changes.push({ kind: "drill", componentId: comp.id });
  scheduleInteractionRefresh(changes);
}

function openChartFocus(comp: EditorComponent, event: Event) {
  if (!chartHasData(comp)) return;
  focusedChart.value = comp;
  restoreChartFocusTrigger.value = event.currentTarget instanceof HTMLElement
    ? event.currentTarget
    : null;
  chartFocusOpen.value = true;
}

function closeChartFocus() {
  chartFocusOpen.value = false;
}

function focusChartTitleAfterOpen() {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      focusTitleRef.value?.focus();
    }),
  );
}

function filterValueKey(comp: EditorComponent) {
  return dashboardFilterValueKey(comp as any);
}

function filterControlValue(comp: EditorComponent) {
  return filterValues.value[filterValueKey(comp)];
}

function filterOptionState(comp: EditorComponent): PortalFilterOptionState {
  return filterOptionStates.value[comp.id] || { options: [], loading: false, error: '', revisionKey: '' };
}

function filterRuntimeOptions(comp: EditorComponent) {
  const source = normalizeFilterOptionSource(comp.filterConfig as any);
  return source.mode === 'static' ? source.options : filterOptionState(comp).options;
}

function portalFilterOptionRevisionKey(revision: PortalRevisionIdentity): string {
  return [revision.publishRevision, revision.dataRevision, revision.permissionRevision].join(':');
}

async function loadPortalFilterOptions(
  comp: EditorComponent,
  revision: PortalRevisionIdentity,
  generation: number,
) {
  const source = normalizeFilterOptionSource(comp.filterConfig as any);
  if (source.mode === 'static' || (comp.filterConfig?.filterType !== 'select' && comp.filterConfig?.filterType !== 'checkbox')) return;
  const dashboardId = String(route.params.id || '');
  if (!dashboardId) return;
  const revisionKey = portalFilterOptionRevisionKey(revision);
  const previous = filterOptionState(comp);
  filterOptionStates.value = {
    ...filterOptionStates.value,
    [comp.id]: {
      options: previous.revisionKey === revisionKey ? previous.options : [],
      loading: true,
      error: '',
      revisionKey,
    },
  };
  try {
    const response = await apiPost<{
      options: Array<{ label: string; value: unknown }>;
    }>(`/api/portal/dashboards/${dashboardId}/filter-options/${comp.id}`, {
      publishRevision: revision.publishRevision,
    });
    const committed = portalRevisionSync.getState().revision;
    if (
      generation !== filterOptionLoadGeneration
      || String(route.params.id || '') !== dashboardId
      || !committed
      || portalFilterOptionRevisionKey(committed) !== revisionKey
    ) return;
    filterOptionStates.value = {
      ...filterOptionStates.value,
      [comp.id]: { options: response.data.options || [], loading: false, error: '', revisionKey },
    };
  } catch (requestError: any) {
    if (generation !== filterOptionLoadGeneration || String(route.params.id || '') !== dashboardId) return;
    filterOptionStates.value = {
      ...filterOptionStates.value,
      [comp.id]: {
        options: previous.revisionKey === revisionKey ? previous.options : [],
        loading: false,
        error: requestError?.response?.data?.message || requestError?.message || '筛选选项加载失败',
        revisionKey,
      },
    };
  }
}

async function loadPortalFilterOptionsForCommittedRevision(revision: PortalRevisionIdentity) {
  const generation = ++filterOptionLoadGeneration;
  const dynamicFilters = components.value.filter((component) => {
    if (component.innerType !== 'filter') return false;
    const source = normalizeFilterOptionSource(component.filterConfig as any);
    return source.mode !== 'static'
      && (component.filterConfig?.filterType === 'select' || component.filterConfig?.filterType === 'checkbox');
  });
  const revisionKey = portalFilterOptionRevisionKey(revision);
  markPortalFilterOptionsLoading(dynamicFilters, revisionKey);
  await runBoundedAsyncPool(dynamicFilters, PORTAL_FILTER_OPTION_CONCURRENCY, async (comp) => {
    if (generation !== filterOptionLoadGeneration) return;
    await loadPortalFilterOptions(comp, revision, generation);
  });
}

function markPortalFilterOptionsLoading(filters: EditorComponent[], revisionKey: string) {
  const nextStates = { ...filterOptionStates.value };
  for (const comp of filters) {
    const previous = filterOptionState(comp);
    nextStates[comp.id] = {
      options: previous.revisionKey === revisionKey ? previous.options : [],
      loading: true,
      error: '',
      revisionKey,
    };
  }
  filterOptionStates.value = nextStates;
}

function retryPortalFilterOptions(comp: EditorComponent) {
  const revision = portalRevisionSync.getState().revision;
  if (!revision) return;
  void loadPortalFilterOptions(comp, revision, filterOptionLoadGeneration);
}

function dashboardRuntimeInput() {
  return {
    components: activeLayoutComponents.value as any[],
    currentPageId: currentPageId.value,
    filterValues: filterValues.value,
    chartSelections: chartSelections.value,
    drillStates: drillStates.value,
  };
}

function buildRuntimePayload(
  componentIds?: string[],
  refreshReason?: DashboardRefreshReason,
) {
  const payload = buildDashboardRuntimePayload(dashboardRuntimeInput());
  return {
    ...payload,
    ...(componentIds?.length ? { componentIds } : {}),
    ...(refreshReason ? { refreshReason } : {}),
  };
}

function buildAllPagesRuntimePayload(
  componentIds?: string[],
  refreshReason?: DashboardRefreshReason,
) {
  const payload = buildDashboardRuntimePayloadForAllPages(dashboardRuntimeInput());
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

function refreshPlanForChanges(changes: DashboardRuntimeChange[], explicitComponentIds?: string[]) {
  const reason = refreshReasonForChanges(changes);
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

function mergeRuntimeChanges(
  previous: DashboardRuntimeChange[],
  next: DashboardRuntimeChange[],
): DashboardRuntimeChange[] {
  const merged = new Map<string, DashboardRuntimeChange>();
  [...previous, ...next].forEach((change) => {
    merged.set(`${change.kind}:${change.componentId || ""}`, change);
  });
  return [...merged.values()];
}

function revisionIdentityFromDetail(detail: DashboardDetail): PortalRevisionIdentity | null {
  return parsePortalRevisionIdentity(detail);
}

function revisionIdentityFromData(data: DashboardData): PortalRevisionIdentity | null {
  return parsePortalRevisionIdentity(data);
}

function updatePortalRevisionRefs(revision: PortalRevisionIdentity | null) {
  currentPublishRevision.value = revision?.publishRevision ?? null;
  currentDataRevision.value = revision?.dataRevision ?? null;
  currentPermissionRevision.value = revision?.permissionRevision ?? null;
}

function commitPortalRevisionState(
  revision: PortalRevisionIdentity | null,
  etag?: string,
) {
  const committed = portalRevisionSync.getState();
  portalRevisionSync.commitState({
    revision,
    etag: etag ?? (samePortalRevisionIdentity(committed.revision, revision) ? committed.etag : undefined),
  });
}

type ResourceRequestContext = {
  dashboardId: string;
  routeGeneration: number;
  requestVersion?: number;
};

function resourceRequestContext(dashboardId: string, requestVersion?: number): ResourceRequestContext {
  return { dashboardId, routeGeneration: dashboardRouteGeneration, requestVersion };
}

function invalidateDashboardViewRequests() {
  dashboardViewActive = false;
  dashboardRouteGeneration += 1;
  requestCoordinator.nextVersion();
}

function isCurrentResourceRequest(context: ResourceRequestContext): boolean {
  return canApplyResourceRequest({
    requestedResourceId: context.dashboardId,
    currentResourceId: String(route.params.id || ''),
    requestedGeneration: context.routeGeneration,
    currentGeneration: dashboardRouteGeneration,
    requestVersionCurrent: context.requestVersion === undefined || requestCoordinator.isCurrent(context.requestVersion),
  });
}

async function navigateToResourceStatus(
  requestError: unknown,
  context: ResourceRequestContext,
): Promise<boolean> {
  if (!isCurrentResourceRequest(context)) return false;
  const statusPath = resourceStatusPath(requestError);
  if (!statusPath) return false;
  clearProtectedPortalState();
  commitPortalRevisionState(null, undefined);
  error.value = true;
  loading.value = false;
  if (route.path !== statusPath) {
    await router.replace({ path: statusPath, query: { returnTo: route.fullPath } });
  }
  return true;
}

async function fetchPortalRevisionSnapshot(etag?: string): Promise<PortalRevisionResponse> {
  const id = route.params.id as string;
  if (!id) return { status: 304, etag, data: null };
  const requestContext = resourceRequestContext(id);
  try {
    const response = await apiGetRaw<PortalRevisionIdentity>(`/api/portal/dashboards/${id}/revisions`, etag);
    if (!isCurrentResourceRequest(requestContext)) return { status: 304, etag: response.etag, data: null };
    if (response.status === 304) return { status: 304, etag: response.etag, data: null };
    if (response.code !== 0 || !response.data) throw new Error(response.message || "发布版本检查失败");
    const revision = parsePortalRevisionIdentity(response.data);
    if (!revision) throw new Error("发布版本身份不完整");
    return { status: response.status, etag: response.etag, data: revision };
  } catch (requestError: any) {
    await navigateToResourceStatus(requestError, requestContext);
    throw requestError;
  }
}

function updateFilter(comp: EditorComponent, value: unknown) {
  filterValues.value = { ...filterValues.value, [filterValueKey(comp)]: value };
  scheduleFilterChange(
    [{ kind: "filter", componentId: comp.id }],
    dashboardFilterRefreshDebounceMs(currentComponents.value as any[], [comp.id]),
  );
}

function scheduleFilterChange(
  changes: DashboardRuntimeChange[],
  delay = dashboardFilterRefreshDebounceMs(currentComponents.value as any[], changes.map((change) => String(change.componentId || ""))),
) {
  pendingFilterChanges = mergeRuntimeChanges(pendingFilterChanges, changes);
  if (filterRefreshTimer) clearTimeout(filterRefreshTimer);
  filterRefreshTimer = setTimeout(() => {
    const changesToApply = pendingFilterChanges;
    pendingFilterChanges = [];
    filterRefreshTimer = null;
    void handleFilterChange(changesToApply);
  }, delay);
}

function scheduleInteractionRefresh(changes: DashboardRuntimeChange[]) {
  pendingInteractionChanges = mergeRuntimeChanges(pendingInteractionChanges, changes);
  if (interactionRefreshQueued) return;
  interactionRefreshQueued = true;
  const generation = interactionRefreshGeneration;
  requestAnimationFrame(() => queueMicrotask(() => {
    if (generation !== interactionRefreshGeneration) return;
    const changesToApply = pendingInteractionChanges;
    pendingInteractionChanges = [];
    interactionRefreshQueued = false;
    void handleFilterChange(changesToApply);
  }));
}

function clearPortalChip(chip: PortalFilterChip) {
  if (chip.kind === "interaction") {
    clearInteractionSource(chip.id);
    return;
  }
  const target = currentComponents.value.find((component) => component.id === chip.id);
  if (!target) return;
  updateFilter(target, undefined);
}

async function handleFilterChange(changes: DashboardRuntimeChange[] = [], explicitComponentIds?: string[]) {
  const id = route.params.id as string;
  if (!id) return;
  const plan = refreshPlanForChanges(changes, explicitComponentIds);
  const componentIds = plan.componentIds;
  if (changes.length && componentIds?.length === 0) return;
  await fetchComponentData(id, buildRuntimePayload(componentIds, plan.reason), false);
}

type PortalLoadOptions = {
  rethrow?: boolean;
  commitRevision?: boolean;
  expectedRevision?: PortalRevisionIdentity;
  preserveVisibleSnapshot?: boolean;
  deferCommit?: boolean;
};

type PortalDashboardSnapshot = {
  dashboard: DashboardDetail;
  canvasStyle: CanvasStyle;
  pages: DashboardPage[];
  currentPageId: string;
  components: EditorComponent[];
  componentData: DashboardData;
  revision: PortalRevisionIdentity;
};

function assertExpectedPortalRevision(
  actual: PortalRevisionIdentity,
  expected?: PortalRevisionIdentity,
) {
  if (!expected) return;
  if (!samePortalRevisionIdentity(actual, expected)) throw new Error("发布版本身份在加载期间已变化");
}

function buildPortalDashboardSnapshot(
  detail: DashboardDetail,
  data: DashboardData,
  dataComponents: ComponentDataItem[],
): PortalDashboardSnapshot {
  const detailRevision = revisionIdentityFromDetail(detail);
  const dataRevision = revisionIdentityFromData(data);
  if (!detailRevision || !dataRevision) throw new Error("发布版本信息缺失");
  if (!samePortalRevisionIdentity(detailRevision, dataRevision)) {
    throw new Error("看板定义与数据响应版本身份不匹配");
  }

  const snapshotPages = normalizePages(data.pages || detail.pages);
  const firstPageId = snapshotPages[0]?.id || "page_1";
  const requestedPageId = data.currentPageId || detail.currentPageId;
  const snapshotCurrentPageId = requestedPageId && snapshotPages.some((page) => page.id === requestedPageId)
    ? requestedPageId
    : firstPageId;
  const snapshotDashboard = {
    ...detail,
    themeSnapshot: detailThemeSnapshot(detail),
  };
  const snapshotData = { ...data, components: dataComponents };

  return {
    dashboard: snapshotDashboard,
    canvasStyle: mergeCanvasStyle(data.canvasStyle || detail.canvasStyle),
    pages: snapshotPages,
    currentPageId: snapshotCurrentPageId,
    components: normalizeComponents(detail.components || [], firstPageId, dataComponents),
    componentData: snapshotData,
    revision: dataRevision,
  };
}

function commitPortalSnapshot(candidate: PortalDashboardSnapshot) {
  clearScheduledRefreshes();
  clearDashboardInteractions();
  dashboard.value = candidate.dashboard;
  componentData.value = candidate.componentData;
  canvasStyleConfig.value = candidate.canvasStyle;
  pages.value = candidate.pages;
  suppressCommittedPageRefresh = candidate.currentPageId !== currentPageId.value;
  currentPageId.value = candidate.currentPageId;
  components.value = candidate.components;
  filterValues.value = {};
  refreshingComponentIds.value = new Set();
  refreshingVersions.clear();
  document.title = `${candidate.dashboard.dashboardName} - 三青漆 BI`;
}

async function reloadProtectedPortalDashboard(expectedRevision: PortalRevisionIdentity) {
  return loadAll({
    rethrow: true,
    commitRevision: false,
    expectedRevision,
    preserveVisibleSnapshot: true,
    deferCommit: true,
  });
}

async function revalidateProtectedPortalDashboard(expectedRevision: PortalRevisionIdentity) {
  clearProtectedPortalState();
  return loadAll({ rethrow: true, commitRevision: false, expectedRevision, deferCommit: true });
}

async function loadAll(
  options: PortalLoadOptions = {},
): Promise<PortalRevisionIdentity | PortalRevisionActivation | void> {
  const id = route.params.id as string;
  if (!id) {
    error.value = true;
    loading.value = false;
    if (options.rethrow) throw new Error("看板标识缺失");
    return;
  }

  const keepVisibleSnapshot = options.preserveVisibleSnapshot === true && Boolean(dashboard.value);
  if (!keepVisibleSnapshot) loading.value = true;
  error.value = false;
  const version = requestCoordinator.nextVersion();
  const requestContext = resourceRequestContext(id, version);

  try {
    const detailRes = await apiGet<DashboardDetail>(`/api/portal/dashboards/${id}`);
    if (!isCurrentResourceRequest(requestContext)) return;
    if (detailRes.code !== 0 || !detailRes.data) throw new Error(detailRes.message || "加载失败");
    const detail = {
      ...detailRes.data,
      themeSnapshot: detailThemeSnapshot(detailRes.data),
    };
    const revision = revisionIdentityFromDetail(detail);
    if (!revision) throw new Error("发布版本信息缺失");
    assertExpectedPortalRevision(revision, options.expectedRevision);

    const candidatePages = normalizePages(detail.pages);
    const firstPageId = candidatePages[0]?.id || "page_1";
    const candidatePageId = detail.currentPageId && candidatePages.some((page) => page.id === detail.currentPageId)
      ? detail.currentPageId
      : firstPageId;
    const candidateComponents = normalizeComponents(detail.components || [], firstPageId);
    const candidateActiveComponents = visibleDashboardLayoutComponents(candidateComponents);
    const initialComponentIds = candidateActiveComponents
      .filter((component) => (component.pageId || firstPageId) === candidatePageId && isChartLike(component))
      .map((component) => component.id);
    const initialPayload = {
      ...buildDashboardRuntimePayload({
        components: candidateActiveComponents as any[],
        currentPageId: candidatePageId,
        filterValues: {},
        chartSelections: {},
        drillStates: {},
      }),
      componentIds: initialComponentIds,
      refreshReason: "initialLoad" as const,
      publishRevision: revision.publishRevision,
    };
    const requestToken = requestCoordinator.beginComponentRequest(initialComponentIds);
    let initialData: DashboardData;
    if (initialComponentIds.length === 0) {
      initialData = {
        dashboardId: revision.dashboardId,
        publishRevision: revision.publishRevision,
        dashboardConfigRevision: revision.dashboardConfigRevision,
        dataRevision: revision.dataRevision,
        permissionRevision: revision.permissionRevision,
        presentationPolicyVersion: revision.presentationPolicyVersion,
        presentationPolicyFingerprint: revision.presentationPolicyFingerprint,
        themeSnapshot: detail.themeSnapshot,
        canvasStyle: detail.canvasStyle,
        pages: candidatePages,
        currentPageId: candidatePageId,
        filters: {},
        components: [],
      };
    } else {
      const dataRes = await requestCoordinator.runAbortable(
        `${id}:initial:${revision.publishRevision}`,
        initialComponentIds,
        (signal) => apiPost<DashboardData>(`/api/portal/dashboards/${id}/data`, initialPayload, { signal }),
      );
      if (dataRes.code !== 0 || !dataRes.data) throw new Error(dataRes.message || "数据加载失败");
      initialData = dataRes.data;
    }
    if (!isCurrentResourceRequest(requestContext)) {
      if (options.rethrow) throw new Error("看板加载请求已失效");
      return;
    }
    const responseRevision = revisionIdentityFromData(initialData);
    if (!responseRevision) throw new Error("数据响应版本信息缺失");
    assertExpectedPortalRevision(responseRevision, options.expectedRevision ?? revision);
    if (!hasExactPortalComponentSet(initialComponentIds, initialData.components || [])) {
      requestCoordinator.discardStaleForComponents(requestToken, initialComponentIds);
      throw new Error("看板数据组件集合不完整");
    }
    const currentResponseComponents = requestCoordinator.currentComponentsFromResponse(requestToken, initialData.components || [], initialComponentIds);
    if (!requestCoordinator.isCurrentForComponents(requestToken, initialComponentIds)) {
      requestCoordinator.discardStaleForComponents(requestToken, initialComponentIds);
      if (options.rethrow) throw new Error("看板加载请求已失效");
      return;
    }

    const candidate = buildPortalDashboardSnapshot(detail, initialData, currentResponseComponents);
    assertExpectedPortalRevision(candidate.revision, options.expectedRevision);
    if (options.deferCommit) {
      return {
        revision: candidate.revision,
        commit: () => {
          commitPortalSnapshot(candidate);
          apiPost(`/api/portal/dashboards/${id}/recent-view`, { filters: filterValues.value }).catch(() => {});
        },
      };
    }
    commitPortalSnapshot(candidate);
    if (options.commitRevision !== false) commitPortalRevisionState(candidate.revision);
    apiPost(`/api/portal/dashboards/${id}/recent-view`, { filters: filterValues.value }).catch(() => {});
    return candidate.revision;
  } catch (e) {
    if (isAbortError(e)) return;
    if (!dashboardViewActive || !isCurrentResourceRequest(requestContext)) return;
    if (apiErrorStatus(e) === 401) return;
    if (await navigateToResourceStatus(e, requestContext)) return;
    console.error("[PortalDashboard] Load failed:", e);
    error.value = !dashboard.value;
    if (options.rethrow) throw e;
  } finally {
    if (isCurrentResourceRequest(requestContext)) loading.value = false;
  }
}

function applyComponentData(
  data: DashboardData,
  replaceAll: boolean,
  expectedRevision: PortalRevisionIdentity,
): PortalRevisionIdentity | null {
  const revision = revisionIdentityFromData(data);
  if (!revision || !acceptPortalDataResponse(revision, expectedRevision)) return null;
  if (replaceAll) {
    componentData.value = data;
    const firstPageId = pages.value[0]?.id || "page_1";
    if (data.canvasStyle) canvasStyleConfig.value = mergeCanvasStyle(data.canvasStyle);
    if (data.pages) pages.value = normalizePages(data.pages);
    components.value = normalizeComponents(dashboard.value?.components || [], firstPageId, data.components || []);
  } else {
    const mergedComponents = mergeComponentDataItems(componentData.value?.components, data.components || []);
    componentData.value = componentData.value
      ? { ...componentData.value, ...data, components: mergedComponents }
      : data;
    mergePreviewComponents(data.components || []);
  }
  return revision;
}

type PortalDataFetchOptions = {
  rethrow?: boolean;
  expectedRevision?: PortalRevisionIdentity;
  deferApply?: boolean;
};

async function fetchComponentData(
  id: string,
  filterPayload: Record<string, unknown> = {},
  replaceAll = false,
  options: PortalDataFetchOptions = {},
): Promise<PortalRevisionIdentity | PortalRevisionActivation | void> {
  const requestRevision = options.expectedRevision ?? portalRevisionSync.getState().revision;
  if (!requestRevision) {
    if (options.rethrow) throw new Error("当前发布版本缺失");
    return;
  }
  const publishRevision = requestRevision.publishRevision;
  const requestContext = resourceRequestContext(id);
  const requestPayload = { ...filterPayload, publishRevision };
  const coordinatedRevisionTarget = Boolean(options.expectedRevision);
  const componentIds = Array.isArray(filterPayload.componentIds)
    ? filterPayload.componentIds.map((componentId) => String(componentId))
    : currentComponents.value.filter((component) => isChartLike(component)).map((component) => component.id);
  const requestToken = requestCoordinator.beginComponentRequest(componentIds);
  setRefreshingComponents(componentIds, requestToken);
  const feedbackStartedAt = Date.now();
  const fingerprint = `${id}:${publishRevision}:${dashboardRuntimeFingerprint(requestPayload as any)}`;
  try {
    const dataRes = await requestCoordinator.runAbortable(
      fingerprint,
      componentIds,
      (signal) => apiPost<DashboardData>(`/api/portal/dashboards/${id}/data`, requestPayload, { signal }),
    );
    if (!isCurrentResourceRequest(requestContext)) {
      if (options.rethrow) throw new Error("看板数据请求已失效");
      return;
    }
    if (dataRes.code !== 0 || !dataRes.data) throw new Error(dataRes.message || "数据加载失败");
    const responseRevision = revisionIdentityFromData(dataRes.data);
    if (!responseRevision) throw new Error("数据响应版本信息缺失");
    const revisionGuard = resolvePortalPartialDataGuard({
      committedRevision: portalRevisionSync.getState().revision,
      requestRevision,
      responseRevision,
      coordinatedRevisionTarget,
    });
    if (!revisionGuard.apply) {
      requestCoordinator.discardStaleForComponents(requestToken, componentIds);
    }
    const canApplyPartialResponse = enforcePortalPartialDataGuard(revisionGuard, {
      clearProtected: () => {
        clearProtectedPortalState();
        loading.value = true;
      },
      reconcile: () => {
        void portalRevisionSync.coordinator.checkNow().catch(() => {});
      },
    });
    if (!canApplyPartialResponse) {
      if (options.rethrow) throw new Error("局部数据响应版本身份已变化");
      return;
    }
    const responseComponents = dataRes.data.components || [];
    const requestStillFullyCurrent = requestCoordinator.isCurrentForComponents(requestToken, componentIds);
    const currentResponseComponents = requestCoordinator.currentComponentsFromResponse(requestToken, responseComponents, componentIds);
    const applyPlan = resolvePortalDataApplyPlan({
      coordinatedRevisionTarget,
      expectedComponentIds: componentIds,
      responseComponents,
      currentResponseComponents,
      requestStillFullyCurrent,
    });
    if (!applyPlan.apply) {
      requestCoordinator.discardStaleForComponents(requestToken, componentIds);
      const reason = applyPlan.reason === "component-set-mismatch"
        ? "看板数据组件集合不完整"
        : "看板数据请求已失效";
      if (coordinatedRevisionTarget || options.rethrow) throw new Error(reason);
      return;
    }
    const canReplaceAll = replaceAll
      && applyPlan.components.length === responseComponents.length
      && requestStillFullyCurrent;
    if (!requestStillFullyCurrent) {
      requestCoordinator.discardStaleForComponents(requestToken, componentIds);
    }
    const candidateData = { ...dataRes.data, components: applyPlan.components };
    if (options.deferApply) {
      return {
        revision: responseRevision,
        commit: () => applyComponentData(candidateData, canReplaceAll, requestRevision),
      };
    }
    const appliedRevision = applyComponentData(candidateData, canReplaceAll, requestRevision);
    if (!appliedRevision) throw new Error("数据响应发布版本不匹配");
    await nextTick();
    return appliedRevision;
  } catch (e) {
    if (isAbortError(e)) {
      if (options.rethrow) throw e;
      return;
    }
    if (!dashboardViewActive || !isCurrentResourceRequest(requestContext)) return;
    if (!requestCoordinator.isCurrentForComponents(requestToken, componentIds)) {
      requestCoordinator.discardStaleForComponents(requestToken, componentIds);
      if (!coordinatedRevisionTarget) return;
    }
    if (apiErrorStatus(e) === 401) return;
    if (await navigateToResourceStatus(e, requestContext)) return;
    console.error("[PortalDashboard] Data fetch failed:", e);
    if (options.rethrow) throw e;
  } finally {
    const remainingFeedback = MIN_REFRESH_FEEDBACK_MS - (Date.now() - feedbackStartedAt);
    if (remainingFeedback > 0) await new Promise((resolve) => setTimeout(resolve, remainingFeedback));
    clearRefreshingComponents(componentIds, requestToken);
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

async function toggleFavorite() {
  if (!dashboard.value) return;
  try {
    const res = await apiPost<{ isFavorite: boolean }>(`/api/portal/dashboards/${dashboard.value.dashboardId}/favorite`);
    if (res.code === 0) {
      dashboard.value.isFavorite = res.data.isFavorite;
      message.success(res.data.isFavorite ? "已收藏" : "已取消收藏");
    }
  } catch {
    message.error("操作失败");
  }
}

async function handleExport() {
  if (!dashboard.value) return;
  exporting.value = true;
  try {
    const result = await apiPost<{ message?: string; downloadUrl?: string }>(
      `/api/portal/dashboards/${dashboard.value.dashboardId}/export`,
      { format: "xlsx", ...buildRuntimePayload() },
    );
    if (result.code === 0) {
      message.success(result.data?.message || "导出任务已创建");
    } else {
      throw new Error(result.message || "导出失败");
    }
  } catch (err: any) {
    message.error(err?.message || "导出失败");
  } finally {
    exporting.value = false;
  }
}

async function loadCurrentRouteAndResumeRevisionSync() {
  const dashboardId = String(route.params.id || "");
  const routeGeneration = dashboardRouteGeneration;
  portalRevisionSync.stop();
  try {
    await loadAll();
  } finally {
    if (
      dashboardViewActive
      && dashboardId
      && routeGeneration === dashboardRouteGeneration
      && String(route.params.id || "") === dashboardId
    ) {
      portalRevisionSync.start();
    }
  }
}

onMounted(() => {
  window.addEventListener('beforeunload', invalidateDashboardViewRequests);
  void loadCurrentRouteAndResumeRevisionSync();
});

onUnmounted(() => {
  invalidateDashboardViewRequests();
  clearScheduledRefreshes();
  window.removeEventListener('beforeunload', invalidateDashboardViewRequests);
  portalRevisionSync.stop();
  previewResizeObserver?.disconnect();
  previewResizeObserver = null;
});

watch(previewBodyRef, (body) => {
  previewResizeObserver?.disconnect();
  previewResizeObserver = null;
  if (!body) return;
  refreshPreviewBodySize();
  if (typeof ResizeObserver !== 'undefined') {
    previewResizeObserver = new ResizeObserver(refreshPreviewBodySize);
    previewResizeObserver.observe(body);
  }
});

watch(
  () => [currentPublishRevision.value, currentDataRevision.value, currentPermissionRevision.value],
  () => {
    const revision = portalRevisionSync.getState().revision;
    if (revision) void loadPortalFilterOptionsForCommittedRevision(revision);
  },
);

watch(chartFocusOpen, (open) => {
  if (open) {
    focusChartTitleAfterOpen();
    return;
  }
  const trigger = restoreChartFocusTrigger.value;
  focusedChart.value = null;
  restoreChartFocusTrigger.value = null;
  requestAnimationFrame(() => {
    trigger?.focus();
  });
});

watch(() => route.params.id, (next, prev) => {
  if (next && next !== prev) {
    dashboardRouteGeneration += 1;
    clearProtectedPortalState();
    commitPortalRevisionState(null, undefined);
    void loadCurrentRouteAndResumeRevisionSync();
  }
});

watch(currentPageId, (pageId, previousPageId) => {
  if (suppressCommittedPageRefresh) {
    suppressCommittedPageRefresh = false;
    return;
  }
  if (!previousPageId || pageId === previousPageId || loading.value || !dashboard.value) return;
  handleFilterChange([{ kind: "page", componentId: pageId }]);
});
</script>

<style scoped>
.dashboard-view {
  width: 100%;
  min-width: 0;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.dashboard-spin {
  flex: 1;
  min-height: 0;
  display: block;
}

.dashboard-spin > :deep(.ant-spin-nested-loading),
.dashboard-spin > :deep(.ant-spin-nested-loading > .ant-spin-container) {
  height: 100%;
  min-height: 0;
}

.dashboard-spin > :deep(.ant-spin-nested-loading > .ant-spin-container) {
  display: flex;
  flex-direction: column;
}

.dashboard-layout {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}

.dashboard-toolbar {
  flex: 0 0 auto;
  min-width: 0;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  max-height: 56px;
  padding: 6px 10px;
  box-sizing: border-box;
  overflow: visible;
  border: 1px solid var(--portal-table-border);
  border-radius: var(--product-radius-control);
  background: color-mix(in srgb, var(--portal-page-inactive-surface) 88%, transparent);
  box-shadow: 0 10px 24px rgba(24, 103, 96, 0.06);
  backdrop-filter: blur(12px) saturate(130%);
  -webkit-backdrop-filter: blur(12px) saturate(130%);
}

.portal-inline-directory {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid var(--portal-table-border);
  border-radius: 999px;
  background: var(--portal-page-inactive-surface);
  color: var(--portal-text-primary);
  font-size: var(--portal-ui-font-size);
  font-weight: 760;
  text-decoration: none;
  white-space: nowrap;
}

.portal-inline-directory:hover,
.portal-inline-directory:focus-visible {
  border-color: var(--portal-focus-ring);
  color: var(--portal-text-primary);
  outline: 0;
}

.dashboard-canvas-panel {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.dashboard-layout--business .dashboard-canvas-panel {
  overflow: hidden;
}

.dashboard-header {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0;
}

.header-info {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 4px 10px;
  overflow: hidden;
}

.dashboard-kicker {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 60px;
  min-height: 22px;
  margin: 0;
  padding: 0 8px;
  border: 1px solid var(--portal-table-border);
  border-radius: 999px;
  background: var(--portal-page-active-surface);
  color: var(--portal-text-secondary);
  font-size: 12px;
  font-weight: 650;
  line-height: 20px;
  white-space: nowrap;
}

.dashboard-title {
  min-width: 0;
  max-width: min(28vw, 420px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 20px;
  line-height: 1.25;
  font-weight: 650;
  color: var(--portal-text-primary);
  margin: 0;
}

.dashboard-desc {
  display: none;
  flex-basis: 100%;
  margin: 0;
  font-size: var(--portal-ui-font-size);
  color: var(--portal-text-secondary);
}

.dashboard-meta {
  flex: 0 0 auto;
  margin: 0;
  font-size: 13px;
  white-space: nowrap;
  color: var(--portal-text-secondary);
}

.header-actions {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 6px;
  flex-shrink: 0;
}

.header-actions :deep(.ant-btn) {
  flex: 0 0 auto;
  min-width: 72px;
}

.header-secondary-action {
  display: none;
}

.portal-secondary-actions {
  flex: 0 0 auto;
}

.page-switcher {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: min(42vw, 520px);
  min-width: 0;
  margin-bottom: 0;
  padding: 6px 8px;
  background: var(--portal-page-inactive-surface);
  border: 1px solid var(--portal-table-border);
  border-radius: 8px;
  overflow-x: auto;
  overflow-y: hidden;
}

.page-switcher__nav,
.page-switcher__status {
  flex: 0 0 auto;
}

.page-switcher__nav {
  width: auto;
}

.page-switcher__tabs {
  flex: 0 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 1px 2px 3px;
  scrollbar-width: thin;
}

.page-switcher__tabs :deep(.ant-btn) {
  flex: 0 0 auto;
}

.page-switcher__status {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-left: auto;
}

.page-switcher :deep(.ant-btn-default) { background: var(--portal-page-inactive-surface); color: var(--portal-page-inactive-text); border-color: var(--portal-table-border); }
.page-switcher :deep(.ant-btn-primary) { background: var(--portal-page-active-surface); color: var(--portal-text-primary); border-color: var(--portal-page-active-text); }

.page-count {
  color: var(--portal-page-inactive-text);
  font-size: var(--portal-ui-font-size);
  white-space: nowrap;
}

.portal-state-card {
  margin: auto;
  padding: 32px 24px;
  border: 1px solid var(--portal-table-border);
  border-radius: 8px;
  background: var(--portal-surface-component);
}

.portal-widget-card__state {
  color: var(--portal-text-secondary);
}

.portal-reading-shell {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  display: flex;
  align-items: stretch;
  overflow: hidden;
  padding: 0;
  box-sizing: border-box;
  background: transparent;
}

.portal-reading-mode-bar {
  flex: 0 0 34px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 0;
  padding: 3px 0;
  box-sizing: border-box;
}

.portal-reading-mode-bar :deep(.ant-segmented) {
  color: var(--portal-text-secondary);
  background: var(--portal-page-inactive-surface);
  border: 1px solid var(--portal-table-border);
}

.portal-reading-mode-bar :deep(.ant-segmented-item-selected) {
  color: var(--portal-text-primary);
  background: var(--portal-page-active-surface);
}

.portal-reading-shell--adaptive,
.portal-reading-shell--authored {
  align-items: flex-start;
  overflow: auto;
}

.portal-empty-overlay {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  margin: 0;
}

.dashboard-layout--business .portal-reading-shell {
  overflow: hidden;
  align-items: stretch;
}

.dashboard-layout--business .portal-reading-shell--adaptive,
.dashboard-layout--business .portal-reading-shell--authored {
  align-items: flex-start;
  overflow: auto;
}

.portal-widget-card {
  position: relative;
  z-index: 3;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  box-sizing: border-box;
  transition: opacity 0.16s ease, box-shadow 0.16s ease;
}

.portal-chart-adjacent-summary { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
.portal-chart-detail-button { position: absolute; right: 8px; bottom: 8px; z-index: 7; display: inline-flex; align-items: center; gap: 5px; min-height: 28px; padding: 0 9px; border: 1px solid var(--portal-table-border); border-radius: 999px; background: color-mix(in srgb, var(--portal-surface-component) 88%, transparent); color: var(--portal-text-primary); font-size: var(--portal-chart-font-size); font-weight: 650; cursor: pointer; }
.portal-chart-detail-button:hover,
.portal-chart-detail-button:focus-visible { border-color: var(--portal-focus-ring); color: var(--portal-text-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--portal-focus-ring) 22%, transparent); outline: 0; }
.portal-chart-focus-modal__content { color: var(--portal-text-primary); }
.portal-chart-focus-modal__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.portal-chart-focus-modal__content h2 { margin: 0; color: var(--portal-text-primary); font-size: 22px; font-weight: 900; line-height: 1.35; }
.portal-chart-focus-modal__content h2:focus-visible { outline: 2px solid var(--portal-focus-ring); outline-offset: 4px; }
.portal-chart-focus-modal__close { flex: 0 0 auto; min-height: 32px; padding: 0 12px; border: 1px solid var(--portal-table-border); border-radius: 999px; background: var(--portal-table-zebra-surface); color: var(--portal-text-secondary); font: inherit; font-size: 13px; font-weight: 750; cursor: pointer; }
.portal-chart-focus-modal__close:hover,
.portal-chart-focus-modal__close:focus-visible { border-color: var(--portal-focus-ring); color: var(--portal-text-primary); outline: 0; }
.portal-chart-focus-modal__summary { margin: 12px 0 16px; color: var(--portal-text-secondary); font-size: 14px; line-height: 1.65; }
.portal-chart-focus-modal__filters { margin-bottom: 16px; padding: 12px 14px; border: 1px solid var(--portal-table-border); border-radius: var(--product-radius-control); background: var(--portal-table-zebra-surface); }
.portal-chart-focus-modal__filters h3 { margin: 0 0 8px; color: var(--portal-text-primary); font-size: 14px; font-weight: 850; }
.portal-chart-focus-modal__filters ul { margin: 0; padding-left: 18px; color: var(--portal-text-secondary); }
.portal-chart-focus-modal__filters p { margin: 0; color: var(--portal-text-secondary); }
.portal-chart-focus-modal__table {
  overflow: hidden;
  border: 1px solid var(--product-glass-border);
  border-radius: var(--product-radius-control);
  background: var(--product-glass-table-row-background);
  box-shadow: inset 0 1px 0 var(--product-glass-inner-border), 0 10px 24px rgba(24, 103, 96, 0.07);
  backdrop-filter: blur(12px) saturate(130%);
  -webkit-backdrop-filter: blur(12px) saturate(130%);
}
.portal-chart-focus-modal__table :deep(.ant-table),
.portal-chart-focus-modal__table :deep(.ant-table-container),
.portal-chart-focus-modal__table :deep(.ant-table-content) {
  background: transparent;
  color: var(--portal-table-text);
}
.portal-chart-focus-modal__table :deep(.ant-table-container) {
  border-start-start-radius: var(--product-radius-control);
  border-start-end-radius: var(--product-radius-control);
}
.portal-chart-focus-modal__table :deep(.ant-table-thead > tr > th) {
  background: var(--product-glass-table-header-background);
  border-color: var(--product-glass-border);
  color: var(--product-text-secondary);
  font-weight: 850;
}
.portal-chart-focus-modal__table :deep(.ant-table-tbody > tr > td) {
  background: var(--product-glass-table-row-background);
  border-color: var(--product-glass-border);
  color: var(--product-text-primary);
}
.portal-chart-focus-modal__table :deep(.ant-table-tbody > tr.ant-table-row:hover > td) {
  background: var(--product-glass-table-row-hover-background);
}
.portal-chart-focus-modal__table :deep(.ant-table-cell-fix-left),
.portal-chart-focus-modal__table :deep(.ant-table-cell-fix-right) {
  background: var(--product-glass-table-row-background);
}
.portal-chart-focus-modal__table :deep(.ant-table-tbody > tr.ant-table-row:hover > .ant-table-cell-fix-left),
.portal-chart-focus-modal__table :deep(.ant-table-tbody > tr.ant-table-row:hover > .ant-table-cell-fix-right) {
  background: var(--product-glass-table-row-hover-background);
}
.portal-chart-focus-modal__table :deep(.ant-table-placeholder) {
  background: var(--product-glass-table-row-background);
  color: var(--product-text-secondary);
}
.portal-chart-focus-modal__table :deep(.ant-pagination) {
  margin: 12px 0 4px;
}
.portal-chart-focus-modal__table :deep(.ant-pagination-item),
.portal-chart-focus-modal__table :deep(.ant-pagination-prev .ant-pagination-item-link),
.portal-chart-focus-modal__table :deep(.ant-pagination-next .ant-pagination-item-link) {
  border-color: var(--product-glass-border);
  background: var(--product-glass-control-background);
}
.portal-chart-focus-modal__table :deep(.ant-pagination-item a),
.portal-chart-focus-modal__table :deep(.ant-pagination-prev button),
.portal-chart-focus-modal__table :deep(.ant-pagination-next button) {
  color: var(--product-text-secondary);
}
.portal-chart-focus-modal__table :deep(.ant-pagination-item-active) {
  border-color: var(--portal-focus-ring);
  background: var(--portal-state-selected-surface);
}
.portal-chart-focus-modal__table :deep(.ant-pagination-item-active a) {
  color: var(--product-text-primary);
}
.portal-filter-chip-bar {
  flex-shrink: 0;
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: nowrap;
  gap: 6px;
  max-width: min(32vw, 420px);
  min-height: 0;
  margin-bottom: 0;
  padding: 4px 6px;
  border: 1px solid var(--portal-table-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--portal-surface-component) 86%, transparent);
}

.portal-filter-chip-bar__label {
  color: var(--portal-text-secondary);
  font-size: var(--portal-ui-font-size);
  white-space: nowrap;
}

.portal-filter-chip {
  flex: 0 1 240px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: auto;
  max-width: 240px;
  min-width: 0;
  min-height: 28px;
  padding: 0 8px;
  border: 1px solid var(--portal-border-subtle);
  border-radius: 999px;
  background: var(--portal-state-selected-surface);
  color: var(--portal-text-primary);
  font-size: var(--portal-ui-font-size);
  line-height: 26px;
  white-space: nowrap;
  cursor: pointer;
}

.portal-filter-chip span,
.portal-filter-chip i {
  flex: 0 0 auto;
  white-space: nowrap;
}

.portal-filter-chip strong {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 650;
}

.portal-filter-chip i {
  color: var(--portal-text-secondary);
  font-style: normal;
}

.portal-chart,
.text-component,
.picture-component,
.filter-component,
.decoration-component {
  width: 100%;
  height: 100%;
}

.portal-chart {
  background: var(--portal-surface-plot, transparent);
  position: relative;
  color: var(--portal-text-primary);
  overflow: hidden;
}

.portal-chart-body {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

@media (pointer: coarse) {
  .header-actions :deep(.ant-btn),
  .page-switcher :deep(.ant-btn),
  .portal-filter-chip {
    min-height: 40px;
  }
}

@media (max-width: 767px) {
  .dashboard-view {
    height: calc(100dvh - 120px);
  }

  .dashboard-layout {
    flex-direction: column;
    gap: 10px;
  }

  .dashboard-toolbar {
    flex: 0 0 auto;
  }

  .dashboard-canvas-panel {
    flex: 1;
    min-height: 0;
  }

  .dashboard-header {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .header-actions {
    width: 100%;
    flex-wrap: wrap;
  }

  .page-switcher {
    align-items: stretch;
    gap: 6px;
  }

  .page-switcher__status {
    padding-left: 6px;
  }

  .portal-filter-chip-bar {
    max-width: 100%;
    overflow-x: hidden;
    overflow-y: auto;
  }

}

.portal-chart :deep(.ant-table),
.portal-chart :deep(.ant-table-container),
.portal-chart :deep(.ant-table-content) {
  background: var(--portal-table-row-surface);
  color: var(--portal-table-text);
}
.portal-chart :deep(.ant-table-thead > tr > th) {
  background: var(--portal-table-header-surface);
  color: var(--portal-table-text);
  border-color: var(--portal-table-border);
}
.portal-chart :deep(.ant-table-tbody > tr > td) {
  background: var(--portal-table-row-surface);
  color: var(--portal-table-text);
  border-color: var(--portal-table-border);
}
.portal-chart :deep(.ant-table-tbody > tr.ant-table-row:hover > td) {
  background: var(--portal-state-selected-surface);
}
.portal-chart :deep(.ant-pagination-item),
.portal-chart :deep(.ant-pagination-prev .ant-pagination-item-link),
.portal-chart :deep(.ant-pagination-next .ant-pagination-item-link) {
  background: var(--portal-table-pagination-surface);
  border-color: var(--portal-table-border);
}
.portal-chart :deep(.ant-pagination-item a),
.portal-chart :deep(.ant-pagination-prev button),
.portal-chart :deep(.ant-pagination-next button) {
  color: var(--portal-table-text);
}
.portal-chart :deep(.ant-pagination-item-active) {
  background: var(--portal-state-selected-surface);
  border-color: var(--portal-focus-ring);
}


.echarts-instance {
  width: 100%;
  height: 100%;
}

.drill-breadcrumb {
  position: absolute;
  top: 8px;
  left: 10px;
  z-index: 4;
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: calc(100% - 20px);
  padding: 3px 6px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
  overflow-x: auto;
}

.drill-breadcrumb-item {
  border: 0;
  background: transparent;
  color: #1677ff;
  font-size: var(--portal-chart-font-size);
  line-height: 18px;
  cursor: pointer;
  white-space: nowrap;
  padding: 0 4px;
}

.drill-breadcrumb-item + .drill-breadcrumb-item::before {
  content: "/";
  color: var(--portal-text-secondary);
  margin-right: 6px;
}

.linkage-condition {
  position: absolute;
  top: 8px;
  right: 10px;
  z-index: 4;
  max-width: 46%;
  padding: 3px 8px;
  border-radius: 999px;
  background: #ecfdf5;
  border: 1px solid #bbf7d0;
  color: #047857;
  font-size: var(--portal-chart-font-size);
  line-height: 18px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.text-component {
  padding: 14px;
  overflow: auto;
  font-size: 14px;
  line-height: 1.6;
  color: var(--portal-text-primary);
  background: var(--portal-surface-component);
}

.picture-component {
  overflow: hidden;
}

.picture-component img {
  width: 100%;
  height: 100%;
  display: block;
}

.filter-component {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: transparent;
}

.filter-label {
  font-size: var(--portal-ui-font-size);
  font-weight: 600;
  color: var(--portal-text-primary);
  white-space: nowrap;
}

.filter-control {
  flex: 1;
  min-width: 0;
  height: var(--portal-filter-control-height);
  color: var(--portal-filter-control-text);
}

.filter-component :deep(.ant-select-selector),
.filter-component :deep(.ant-picker),
.filter-component :deep(.ant-input),
.filter-component :deep(.ant-input-affix-wrapper) {
  min-height: var(--portal-filter-control-height);
  background: var(--portal-filter-control-surface) !important;
  border-color: var(--portal-filter-control-border) !important;
  color: var(--portal-filter-control-text) !important;
}
.filter-component :deep(.ant-select-selection-item),
.filter-component :deep(.ant-picker-input > input),
.filter-component :deep(.ant-input) {
  color: var(--portal-filter-control-text);
}
.filter-component :deep(.ant-select-focused .ant-select-selector),
.filter-component :deep(.ant-picker-focused),
.filter-component :deep(.ant-input:focus),
.filter-component :deep(.ant-input-affix-wrapper-focused) {
  border-color: var(--portal-focus-ring);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--portal-focus-ring) 22%, transparent);
}

.decoration-component {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--portal-text-secondary);
  border: 1px dashed #d9d9d9;
}

.widget-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
