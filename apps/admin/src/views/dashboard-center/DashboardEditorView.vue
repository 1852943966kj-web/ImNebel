<template>
  <PageStatePanel
    :state="editorPageState"
    secondary-action-label="返回看板"
    @retry="retryEditorLoad"
    @login="handleEditorLogin"
    @secondary-action="goBack"
  >
    <div class="dashboard-editor" aria-label="看板编辑器" @keydown="handleKeydown" tabindex="0" ref="editorShell">
    <div class="editor-toolbar">
      <div class="toolbar-left">
        <a-button type="text" @click="goBack"><ArrowLeftOutlined aria-hidden="true" /> 返回</a-button>
        <a-input v-model:value="store.dashboardName" class="title-input" placeholder="看板名称" size="large" :bordered="false" />
      </div>
      <div class="toolbar-center editor-toolstrip">
        <div :key="layoutModeSwitchKey" class="layout-mode-switch" role="group" aria-label="PC 布局模式">
          <a-button
            v-for="option in layoutModeOptions"
            :key="option.value"
            size="small"
            :type="store.canvasStyle.layoutMode === option.value ? 'primary' : 'default'"
            :aria-pressed="store.canvasStyle.layoutMode === option.value"
            @click="store.setLayoutMode(option.value)"
          >
            {{ option.label }}
          </a-button>
        </div>
        <a-space class="asset-actions editor-quick-actions">
          <a-tooltip title="图层">
            <a-button type="text" class="asset-btn" aria-label="查看图层" @click="leftTab = 'layers'"><BorderOutlined aria-hidden="true" /></a-button>
          </a-tooltip>
          <a-tooltip title="联动管理">
            <a-button type="text" class="asset-btn" aria-label="打开联动管理" @click="showLinkageDrawer = true"><LinkOutlined aria-hidden="true" /></a-button>
          </a-tooltip>
          <span class="toolbar-separator"></span>
          <a-tooltip title="撤销 Ctrl+Z"><a-button :disabled="!store.canUndo" aria-label="撤销" @click="store.undo()" size="small"><UndoOutlined aria-hidden="true" /></a-button></a-tooltip>
          <a-tooltip title="重做 Ctrl+Y"><a-button :disabled="!store.canRedo" aria-label="重做" @click="store.redo()" size="small"><RedoOutlined aria-hidden="true" /></a-button></a-tooltip>
        </a-space>
      </div>
      <div class="toolbar-right">
        <a-space>
          <a-tag v-if="isDashboardPublished" color="green">已发布</a-tag>
          <a-tag v-else color="default">草稿</a-tag>
          <a-button v-if="hasActiveInteractions" @click="clearEditorInteractions"><ClearOutlined aria-hidden="true" />清除联动</a-button>
          <a-button @click="openBeautifyModal">一键美化</a-button>
          <a-button @click="openThemeDrawer">主题设置</a-button>
          <a-button @click="handlePreview">预览</a-button>
          <a-button @click="handleSaveClick" :loading="saving">保存</a-button>
          <a-popconfirm title="确认发布此看板？发布后所有授权用户可见" @confirm="handlePublish">
            <a-button type="primary" :loading="publishing">
              {{ isDashboardPublished ? '重新发布' : '发布' }}
            </a-button>
          </a-popconfirm>
        </a-space>
      </div>
    </div>

    <a-alert
      v-if="store.remoteConfigConflict"
      class="remote-config-alert"
      type="warning"
      show-icon
      message="远端配置已变化，请先合并或重新加载"
    />

    <div class="editor-body">
      <div class="analysis-source-panel" :data-primary-mode="analysisSourcePrimaryMode">
        <div class="analysis-source-head">
          <strong>分析表来源</strong>
          <span>{{ selectedAnalysisTable ? chartStepsForImport.length + ' 个图表资产' : '图表资产优先' }}</span>
        </div>
        <a-input-search
          v-model:value="importSearch"
          class="analysis-table-search"
          placeholder="搜索分析表或图表"
          size="small"
          allow-clear
          @focus="ensureAnalysisTablesLoaded"
        />
        <div class="source-mode-tabs" role="tablist" aria-label="左侧面板">
          <button
            type="button"
            :class="{ active: leftTab === analysisSourcePrimaryMode }"
            @click="leftTab = analysisSourcePrimaryMode"
          >分析表</button>
          <button type="button" :class="{ active: leftTab === 'components' }" @click="leftTab = 'components'">控件</button>
          <button type="button" :class="{ active: leftTab === 'layers' }" @click="leftTab = 'layers'">图层</button>
        </div>

        <div v-if="leftTab === analysisSourcePrimaryMode" class="analysis-source-content">
          <a-spin :spinning="listLoading || keyLoading">
            <section class="analysis-source-section">
              <div class="analysis-section-title">
                <strong>分析表</strong>
                <a-button type="link" size="small" @click="ensureAnalysisTablesLoaded">刷新</a-button>
              </div>
              <div class="analysis-table-list">
                <button
                  v-for="table in filteredAnalysisTables"
                  :key="table.id"
                  type="button"
                  :class="['analysis-table-card', { active: selectedAnalysisTable?.id === table.id }]"
                  @click="selectAnalysisTableForPanel(table)"
                >
                  <strong>{{ table.tableName || table.tableCode }}</strong>
                  <span>{{ table.datasetName || table.tableCode }}</span>
                </button>
                <a-empty v-if="filteredAnalysisTables.length === 0" description="暂无分析表" :image="simpleImage" />
              </div>
            </section>

            <section class="analysis-source-section analysis-chart-section">
              <div class="analysis-section-title">
                <strong>可引用图表资产</strong>
                <a-button v-if="chartStepsForImport.length" type="link" size="small" @click="addAllAnalysisCharts">引用全部</a-button>
              </div>
              <div v-if="selectedAnalysisTable" class="analysis-selected-table">
                <strong>{{ selectedAnalysisTable.tableName || selectedAnalysisTable.tableCode }}</strong>
                <span>{{ selectedAnalysisTable.datasetName || '分析表图表资产' }}</span>
              </div>
              <div class="analysis-chart-asset-list">
                <button
                  v-for="chart in filteredChartStepsForImport"
                  :key="chart.id || chart.stepId"
                  type="button"
                  class="analysis-chart-asset-card"
                  draggable="true"
                  @dragstart="onAnalysisChartDragStart($event, chart)"
                  @click="addAnalysisChart(chart)"
                >
                  <span class="analysis-chart-asset-icon">{{ chartTypeShortLabel(chart.chartType || (chart.config || {}).chartType) }}</span>
                  <span class="analysis-chart-asset-main">
                    <strong>{{ chart.title || (chart.config || {}).title || '未命名图表' }}</strong>
                    <span>{{ chartTypeLabel(chart.chartType || (chart.config || {}).chartType) }} · {{ chartAssetFieldSummary(chart) }}</span>
                    <small>{{ isChartAssetImported(chart) ? '已在画布中引用' : '点击或拖拽引用' }} · {{ chartReferenceCount(chart) }} 次引用</small>
                  </span>
                </button>
                <a-empty v-if="selectedAnalysisTable && filteredChartStepsForImport.length === 0" description="该分析表暂无可引用图表资产" :image="simpleImage" />
                <a-empty v-if="!selectedAnalysisTable" description="请选择分析表" :image="simpleImage" />
              </div>
            </section>
          </a-spin>
        </div>

        <div v-else-if="leftTab === 'components'" class="component-palette">
          <section class="analysis-source-section">
            <div class="analysis-section-title"><strong>筛选控件</strong></div>
            <button
              v-for="comp in filterComponents"
              :key="comp.registryKey"
              type="button"
              class="comp-item"
              draggable="true"
              @dragstart="onDragStart($event, comp)"
              @click="addComponent(comp)"
            >
              <component :is="comp.icon" class="comp-icon" aria-hidden="true" />
              <span>{{ comp.label }}</span>
            </button>
          </section>
          <section class="analysis-source-section">
            <div class="analysis-section-title"><strong>基础控件</strong></div>
            <button
              v-for="comp in basicComponents"
              :key="comp.registryKey"
              type="button"
              class="comp-item"
              draggable="true"
              @dragstart="onDragStart($event, comp)"
              @click="addComponent(comp)"
            >
              <component :is="comp.icon" class="comp-icon" aria-hidden="true" />
              <span>{{ comp.label }}</span>
            </button>
          </section>
        </div>

        <div v-else class="layer-list">
          <div v-for="comp in store.currentPageComponents" :key="comp.id"
               :class="['layer-item', { active: store.curComponent?.id === comp.id }]">
            <button
              type="button"
              class="layer-select"
              @click="store.setCurComponent({ component: comp, index: store.componentData.findIndex((item) => item.id === comp.id) })"
            >
              <component :is="comp.icon" class="layer-icon" aria-hidden="true" />
              <span>{{ comp.label }}</span>
            </button>
            <a-tooltip title="删除组件">
              <button type="button" class="layer-delete" :aria-label="`删除${comp.label}`" @click="store.removeComponent(comp.id)">
                <DeleteOutlined aria-hidden="true" />
              </button>
            </a-tooltip>
          </div>
          <a-empty v-if="store.currentPageComponents.length === 0" description="当前分页暂无组件" :image="simpleImage" />
        </div>
      </div>

      <div class="editor-canvas" ref="canvasWrapper"
           @dragover.prevent @drop.prevent="onCanvasDrop"
           @mousedown.self="store.setCurComponent({ component: null })">
        <div class="canvas-workbench" ref="canvasWorkbenchRef">
          <div class="canvas-scroll">
            <div class="canvas-stage" :style="scaledCanvasBoxStyle">
              <div class="canvas-ruler canvas-ruler-top">
                <span v-for="tick in rulerTopTicks" :key="'top-' + tick" :style="{ left: tick * canvasScale + 'px' }">{{ tick }}</span>
              </div>
              <div class="canvas-ruler canvas-ruler-left">
                <span v-for="tick in rulerLeftTicks" :key="'left-' + tick" :style="{ top: tick * canvasScale + 'px' }">{{ tick }}</span>
              </div>
              <div class="canvas-scaler" :style="canvasScalerStyle">
                <div class="canvas-grid" ref="canvasGridRef" :style="canvasGridStyle">
                  <DashboardCanvasBackground
                    :background-color="store.canvasStyle.backgroundColor"
                    :background-image="store.canvasStyle.backgroundImage"
                    :background-fit="store.canvasStyle.backgroundFit"
                    :background-position="store.canvasStyle.backgroundPosition"
                    :background-image-height="store.canvasStyle.backgroundImageHeight"
                    :background-overlay="store.canvasStyle.backgroundOverlay"
                  />
                  <div v-if="dragGuideStyle.x" class="canvas-guide-line canvas-guide-line-y" :style="dragGuideStyle.x"></div>
                  <div v-if="dragGuideStyle.y" class="canvas-guide-line canvas-guide-line-x" :style="dragGuideStyle.y"></div>
                  <EditorComponentWrapper
                    v-for="comp in store.currentPageComponents"
                    :key="comp.id"
                    :element="comp"
                    :theme-runtime="editorThemeRuntime"
                    :isActive="store.curComponent?.id === comp.id"
                    :gridSize="store.canvasStyle.grid"
                    :scale="canvasScale"
                    @select="onCanvasComponentSelect"
                    @updatePosition="(pos: any) => store.updateComponentPosition(comp.id, pos)"
                    @updateGuide="handleDragGuide"
                    @transform-start="(payload: any) => handleComponentTransformStart(comp.id, payload)"
                    @transform-end="(payload: any) => handleComponentTransformEnd(comp.id, payload)"
                  />
                  <div v-if="store.currentPageComponents.length === 0" class="canvas-empty">
                    <BorderOutlined class="empty-icon" aria-hidden="true" />
                    <p>当前分页暂无组件，从左侧拖拽组件到画布</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="canvas-footer">
          <div class="page-strip">
            <div
              v-for="(page, pageIndex) in store.pages"
              :key="page.id"
              class="page-tab-wrap"
            >
              <a-input
                v-if="editingPageId === page.id"
                v-model:value="editingPageName"
                size="small"
                class="page-rename-input"
                @click.stop
                @pressEnter.stop="confirmPageRename"
                @blur="confirmPageRename"
                @keydown.esc.stop="cancelPageRename"
              />
              <a-button
                v-else
                class="page-tab-btn"
                size="small"
                :type="page.id === store.currentPageId ? 'primary' : 'default'"
                @click="store.switchPage(page.id)"
                @dblclick.stop="startPageRename(page.id, page.name || ('页面' + (pageIndex + 1)))"
              >
                <span class="page-tab-name">{{ page.name || ('页面' + (pageIndex + 1)) }}</span>
              </a-button>
              <a-tooltip title="重命名分页">
                <button
                  v-if="editingPageId !== page.id"
                  type="button"
                  class="page-edit-button"
                  :aria-label="`重命名${page.name || ('页面' + (pageIndex + 1))}`"
                  @click="startPageRename(page.id, page.name || ('页面' + (pageIndex + 1)))"
                >
                  <EditOutlined aria-hidden="true" />
                </button>
              </a-tooltip>
            </div>
            <a-button size="small" @click="store.addPage">新增分页</a-button>
            <a-popconfirm
              v-if="store.pages.length > 1"
              title="删除当前分页会同时删除该分页内组件，确认删除？"
              @confirm="store.removePage(store.currentPageId)"
            >
              <a-button size="small" danger>删除分页</a-button>
            </a-popconfirm>
          </div>
          <div class="canvas-meta">
            <span>画布尺寸：{{ store.canvasStyle.width }}×{{ store.canvasStyle.height }}</span>
          </div>
          <div class="canvas-zoom-control">
            <a-tooltip title="缩小画布">
              <a-button size="small" aria-label="缩小画布" @click="zoomCanvas(-1)">−</a-button>
            </a-tooltip>
            <a-select
              class="canvas-zoom-select"
              size="small"
              :value="manualCanvasZoom ?? 'fit'"
              @change="handleCanvasZoomChange"
            >
              <a-select-option value="fit">适应 {{ Math.round(fitCanvasScale * 100) }}%</a-select-option>
            <a-select-option v-for="option in zoomOptions" :key="option" :value="option">
                {{ Math.round(option * 100) }}%
              </a-select-option>
            </a-select>
            <a-input-number
              class="canvas-zoom-percent"
              aria-label="画布缩放百分比"
              size="small"
              :value="customCanvasZoomPercent"
              :min="10"
              :max="400"
              :precision="0"
              :controls="false"
              @change="handleCustomCanvasZoomInput"
              @pressEnter="handleCustomCanvasZoomCommit"
              @blur="handleCustomCanvasZoomCommit"
            />
            <span class="canvas-zoom-percent-suffix">%</span>
            <a-tooltip title="放大画布">
              <a-button size="small" aria-label="放大画布" @click="zoomCanvas(1)">＋</a-button>
            </a-tooltip>
            <a-tooltip
              v-if="selectedChartReadability"
              :title="selectedChartReadability.requiresActualSizeInspection
                ? `当前观察字号约 ${selectedChartReadability.screenMinimumFontSize}px，建议按 1:1 检查`
                : '按实际尺寸检查当前图表'"
            >
              <a-button
                size="small"
                :danger="selectedChartReadability.requiresActualSizeInspection"
                aria-label="1:1检查当前图表"
                @click="focusSelectedChartAtActualSize"
              >
                <FullscreenOutlined aria-hidden="true" />
                1:1检查
              </a-button>
            </a-tooltip>
          </div>
        </div>
      </div>

      <div class="editor-right">
        <template v-if="store.curComponent">
          <div class="prop-header">
            <span class="prop-title">{{ store.curComponent.label }}</span>
            <span class="prop-type">{{ store.curComponent.innerType }}</span>
          </div>
          <div class="prop-tabs">
            <button
              v-for="tab in propertyTabs"
              :key="tab.key"
              type="button"
              :class="['prop-tab', { active: propertyTab === tab.key }]"
              @click="propertyTab = tab.key"
            >{{ tab.label }}</button>
          </div>
          <div class="prop-body">
            <div v-if="propertyTab === 'properties'" class="page-move-panel">
              <span class="page-move-label">所在分页</span>
              <a-select
                :value="store.curComponent.pageId || store.currentPageId"
                size="small"
                style="width: 100%"
                @change="(pageId: string) => store.moveComponentToPage(store.curComponent!.id, pageId)"
              >
                <a-select-option v-for="page in store.pages" :key="page.id" :value="page.id">{{ page.name }}</a-select-option>
              </a-select>
            </div>
            <ComponentAttr :element="store.curComponent" :section="propertyTab" />
            <ChartAttr v-if="store.curComponent.innerType === 'chart'" :element="store.curComponent" :section="propertyTab" />
            <template v-if="propertyTab === 'properties'">
              <FilterAttr v-if="store.curComponent.innerType === 'filter'" :element="store.curComponent" />
              <TextAttr v-if="store.curComponent.innerType === 'text'" :element="store.curComponent" />
              <PictureAttr v-if="store.curComponent.innerType === 'picture'" :element="store.curComponent" />
              <MetricCardAttr v-if="store.curComponent.innerType === 'metricCard'" :element="store.curComponent" />
            </template>
            <div v-if="propertyTab === 'animation' && store.curComponent.innerType !== 'chart'" class="animation-empty">
              当前组件暂无可配置动画
            </div>
          </div>
        </template>
        <div v-else class="prop-empty">
          <a-empty description="点击组件编辑属性" />
        </div>
      </div>
    </div>

    <a-drawer
      :open="showLinkageDrawer"
      title="联动管理"
      placement="right"
      width="760"
      @close="showLinkageDrawer = false"
    >
      <DashboardLinkagePanel
        :components="store.componentData"
        :current-page-id="store.currentPageId"
        @locate="locateLinkageComponent"
      />
    </a-drawer>
    <DashboardThemeDrawer
      :open="themeDrawerOpen"
      :selected-theme-id="store.themeId"
      :layout-mode="store.canvasStyle.layoutMode || 'business'"
      :visual-overrides="store.canvasStyle.dashboardVisualOverrides"
      @trial="store.trialTheme"
      @update-visual-overrides="applyThemeVisualOverrides"
      @apply="applyThemeDrawer"
      @cancel="cancelThemeDrawer"
    />

    <a-modal
      v-model:open="beautifyModalOpen"
      title="一键美化当前页"
      width="760px"
      ok-text="应用美化"
      cancel-text="取消"
      @ok="applyBeautifyPreset"
    >
      <div class="beautify-modal">
        <p class="beautify-intro">
          为当前看板选择一套成品级视觉方案，只替换主题视觉，不改数据字段、筛选器联动和图表点击联动。
        </p>
        <a-radio-group v-model:value="selectedBeautifyPreset" class="beautify-preset-grid">
          <label
            v-for="preset in availableBeautifyPresets"
            :key="preset.id"
            :class="['beautify-preset-card', 'beautify-preset-card--' + preset.id, { active: selectedBeautifyPreset === preset.id }]"
          >
            <a-radio :value="preset.id" />
            <span class="beautify-preset-preview">
              <i></i><i></i><i></i>
            </span>
            <strong>{{ preset.label }}</strong>
            <span>{{ preset.description }}</span>
            <small>适用场景：{{ preset.scenario }}</small>
          </label>
        </a-radio-group>
        <div class="beautify-protection-list" aria-label="美化保护项">
          <a-checkbox checked disabled>保留数据绑定</a-checkbox>
          <a-checkbox checked disabled>保留联动关系</a-checkbox>
          <a-checkbox checked disabled>自动整理布局</a-checkbox>
          <a-checkbox checked disabled>统一图表样式</a-checkbox>
        </div>
      </div>
    </a-modal>

    <a-modal v-model:open="showImportModal" title="从分析表导入图表" width="680px"
      :ok-text="importStep === 0 ? '下一步' : '确认导入'"
      :ok-button-props="{ disabled: importStep === 0 ? !selectedAnalysisTable : selectedCharts.length === 0 }"
      :confirm-loading="importing"
      @ok="handleImportCharts"
      @cancel="showImportModal = false; importStep = 0; selectedAnalysisTable = null; selectedCharts = []; chartStepsForImport = []">
      <a-steps :current="importStep" size="small" style="margin-bottom:16px">
        <a-step title="选择分析表" />
        <a-step title="选择图表" />
      </a-steps>
      <div v-if="importStep === 0">
        <a-input-search v-model:value="importSearch" placeholder="搜索分析表编码或名称" style="margin-bottom:12px" />
        <a-table
          :loading="listLoading"
          :data-source="filteredAnalysisTables"
          :columns="[{title:'编码',dataIndex:'tableCode'},{title:'名称',dataIndex:'tableName'},{title:'数据集',dataIndex:'datasetName'}]"
          :row-selection="{ type:'radio', selectedRowKeys: selectedAnalysisTable ? [selectedAnalysisTable.id] : [], onChange: (keys:any) => onSelectAnalysisTable(keys) }"
          row-key="id" size="small" :pagination="false" :scroll="{ y: 300 }" />
      </div>
      <div v-else>
        <a-button type="link" size="small" @click="goBackToTableList" style="margin-bottom:8px">&lt; 返回选择分析表</a-button>
        <div v-if="chartStepsForImport && chartStepsForImport.length" class="import-chart-actions">
          <a-button size="small" type="link" :disabled="allChartsSelected" @click="selectAllImportCharts">全选</a-button>
          <a-button size="small" type="link" :disabled="selectedCharts.length === 0" @click="clearImportCharts">清空</a-button>
          <span>已选 {{ selectedCharts.length }} / {{ chartStepsForImport.length }}</span>
        </div>
        <div v-if="!chartStepsForImport || chartStepsForImport.length === 0">
          <a-empty description="该分析表暂无图表定义" />
        </div>
        <a-checkbox-group v-model:value="selectedCharts" style="width:100%">
          <div v-for="chart in chartStepsForImport || []" :key="chart.stepId" class="import-chart-option">
            <a-checkbox :value="chart.stepId" class="import-chart-checkbox" />
            <a-tag
              :class="['import-chart-type-tag', 'import-chart-type-tag--' + importChartTypeTone(chart.chartType)]"
              size="small"
            >
              {{ chartTypeLabel(chart.chartType) }}
            </a-tag>
            <span>{{ chart.config?.title || chart.config?.chartType || '--' }}</span>
          </div>
        </a-checkbox-group>
      </div>
    </a-modal>
    </div>
  </PageStatePanel>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { message } from "ant-design-vue";
import {
  ArrowLeftOutlined,
  BorderOutlined,
  ClearOutlined,
  DeleteOutlined,
  EditOutlined,
  FullscreenOutlined,
  LinkOutlined,
  RedoOutlined,
  UndoOutlined,
} from "@ant-design/icons-vue";
import { getComponentListWithKey, createComponent } from "@/editor-components/registry";
import { useDashboardEditorStore } from "@/stores/dashboardEditor";
import {
  getDashboard,
  getDashboardComponentDefinitions,
  getDashboardConfig,
  getDashboardRevisions,
  previewDashboard,
  saveDashboardConfig,
  publishDashboard,
} from "@/services/dashboardCenter";
import { getAnalysisChartAssets } from "@/services/dataCenter";
import { get } from "@/utils/request";
import { extractChartStepsFromFlowConfig } from "@/utils/analysisFlow";
import {
  AdminDashboardDraftPersistenceCoordinator,
  shouldApplyAcceptedRevisionContext,
  useDashboardLiveSync,
} from "@/composables/useDashboardLiveSync";
import { normalizeChartViewConfig } from "@shared/chartConfig";
import {
  arrangeImportedComponents,
  placeDashboardComponentWithoutOverlap,
  type DashboardLayoutRect,
} from "@shared/dashboardLayout";
import { normalizeMetricCardConfig } from "@shared/metricCard";
import { dashboardValueConfigFromAnalysis } from "@shared/dashboardValueFormat";
import { apiErrorStatus, attemptResourceStatusNavigation } from "@shared/apiError";
import { resolvePageState } from "@shared/pageState";
import { canApplyResourceRequest } from "@shared/resourceRequestGuard";
import { consumeFocusReturnContext } from "@shared/productNavigation";
import {
  dashboardFilterRefreshDebounceMs,
  dashboardRuntimeFingerprint,
  DashboardRequestCoordinator,
  planDashboardRefresh,
  type DashboardComponentRequestToken,
  type DashboardRefreshReason,
  type DashboardRuntimeChange,
} from "@shared/dashboardRuntime";
import { dashboardFilterValueKey } from "@shared/dashboardFilterLinkage";
import {
  DASHBOARD_BEAUTIFY_PRESETS,
  type DashboardBeautifyPresetId,
} from "@shared/dashboardBeautify";
import { resolveDashboardThemeRuntime } from "@shared/dashboardThemes";
import { resolveDashboardComponentFrame } from "@shared/dashboardCanvasPresentation";
import { resolveChartEditorReadability } from "@shared/chartTypography";
import DashboardCanvasBackground from "@shared/components/DashboardCanvasBackground.vue";
import PageStatePanel from "@shared/components/PageStatePanel.vue";
import { chartSpecForNewWrite, chartVisualSpecForNewWrite, normalizeAnalysisChartDefinition } from "@sanqingqi/schemas";
import type { AnalysisChartAsset } from "@sanqingqi/schemas";
import type { DashboardConfigSaveResult, DashboardLayoutMode, EditorComponent } from "@/types/dashboard-center";
import type { ComponentRect } from "@/editor-components/canvas/componentResize";
import EditorComponentWrapper from "@/editor-components/canvas/EditorComponent.vue";
import ComponentAttr from "@/editor-components/CommonAttr.vue";
import ChartAttr from "@/editor-components/chart/Attr.vue";
import FilterAttr from "@/editor-components/filter/Attr.vue";
import TextAttr from "@/editor-components/text/Attr.vue";
import PictureAttr from "@/editor-components/picture/Attr.vue";
import MetricCardAttr from "@/editor-components/metricCard/Attr.vue";
import DashboardLinkagePanel from "./DashboardLinkagePanel.vue";
import DashboardThemeDrawer from "./DashboardThemeDrawer.vue";

const route = useRoute();
const router = useRouter();
const store = useDashboardEditorStore();
const editorThemeRuntime = computed(() => resolveDashboardThemeRuntime({
  layoutMode: store.canvasStyle.layoutMode === 'business' ? 'business' : 'commandScreen',
  themeId: store.canvasStyle.themeId || store.themeId,
  themeSnapshot: store.themeSnapshot,
  dashboardOverrides: store.canvasStyle.dashboardVisualOverrides,
}));
const editorRequestCoordinator = new DashboardRequestCoordinator();
let filterRefreshTimer: ReturnType<typeof setTimeout> | null = null;
let pendingFilterComponentIds = new Set<string>();
let editorInteractionRefreshQueued = false;
let editorInteractionRefreshGeneration = 0;
let pendingEditorInteractionChanges: DashboardRuntimeChange[] = [];
interface EditorLoadRequest {
  id: string;
  generation: number;
}

let editorLoadGeneration = 0;

function createEditorLoadRequest(id: string): EditorLoadRequest {
  return { id, generation: ++editorLoadGeneration };
}

function canApplyEditorLoad(request: EditorLoadRequest): boolean {
  return canApplyResourceRequest({
    requestedResourceId: request.id,
    currentResourceId: String(route.params.id || ""),
    requestedGeneration: request.generation,
    currentGeneration: editorLoadGeneration,
  });
}

const dashboardDraftPersistence = new AdminDashboardDraftPersistenceCoordinator<DashboardConfigSaveResult>();
const liveSync = useDashboardLiveSync({
  fetchRevision: async (etag) => {
    const id = store.dashboardId;
    if (!id) return { status: 304, etag, data: null };
    const response = await getDashboardRevisions(
      id,
      store.journalRevision || "0",
      etag || store.revisionEtag,
      { suppressErrorMessage: true },
    );
    return { status: response.status, etag: response.etag, data: response.data ?? null };
  },
  onRevisionAccepted: (revision, etag) => {
    const revisionId = String(revision.dashboardId || "");
    const routeId = String(route.params.id || "");
    if (!revisionId || revisionId !== routeId || revisionId !== store.dashboardId) return;
    if (etag) store.setRevisionEtag(etag);
    if (shouldApplyAcceptedRevisionContext(revision, store.isDirty)) {
      store.setRevisionContext(revision, etag);
    }
  },
  isDirty: () => store.isDirty,
  onRemoveComponents: (ids) => store.removeComponentsByIds(ids),
  onFetchComponentDefinitions: (ids) => getDashboardComponentDefinitions(store.dashboardId, ids),
  onMergeAnalysisDefinitions: (fragments) => store.mergeAnalysisDefinitions(fragments as any),
  onRefreshData: (ids) => refreshEditorData(ids, "dataRevision"),
  onReloadConfig: async () => {
    if (!store.dashboardId) return;
    const request = createEditorLoadRequest(store.dashboardId);
    const applied = await loadEditorData(request);
    if (applied && canApplyEditorLoad(request)) message.info("草稿配置已重新加载");
  },
  onRemoteConfigConflict: (revision) => {
    store.markRemoteConfigConflict(revision);
    message.warning("远端配置已变化，请先合并或重新加载");
  },
});
type PropertyTab = 'properties' | 'appearance' | 'interaction' | 'animation';
const propertyTab = ref<PropertyTab>('properties');
const propertyTabs: Array<{ key: PropertyTab; label: string }> = [
  { key: 'properties', label: '属性' },
  { key: 'appearance', label: '外观' },
  { key: 'interaction', label: '交互' },
  { key: 'animation', label: '动画' },
];
const analysisSourcePrimaryMode = 'analysisSources' as const;
const layoutModeOptions: Array<{ value: DashboardLayoutMode; label: string }> = [
  { value: 'commandScreen', label: '大屏布局' },
  { value: 'business', label: '业务布局' },
];
const layoutModeSwitchKey = computed(() =>
  `${store.canvasStyle.layoutMode || 'commandScreen'}:${store.canvasStyle.themeId || store.themeId}`,
);
const leftTab = ref<typeof analysisSourcePrimaryMode | 'components' | 'layers'>(analysisSourcePrimaryMode);
const saving = ref(false);
const publishing = ref(false);
const editorLoading = ref(true);
const editorLoadError = ref<unknown>(null);
const editorPageState = computed(() => resolvePageState({
  pending: editorLoading.value,
  authorized: true,
  error: editorLoadError.value,
  emptyTitle: "",
  emptyDescription: "",
}));
const publishStatus = ref<string>("DRAFT");
const isDashboardPublished = computed(() => String(publishStatus.value || '').toLowerCase() === 'published');
const hasActiveInteractions = computed(() =>
  Object.values(store.chartSelections).some(Boolean) || Object.values(store.drillStates).some(Boolean),
);
function clearEditorInteractions() { store.clearDashboardInteractions(); }
const showImportModal = ref(false);
const showLinkageDrawer = ref(false);
const themeDrawerOpen = ref(false);
const beautifyModalOpen = ref(false);
const selectedBeautifyPreset = ref<DashboardBeautifyPresetId>("clear-operations");
const availableBeautifyPresets = computed(() => {
  const layoutMode = store.canvasStyle.layoutMode === 'business' ? 'business' : 'commandScreen';
  return DASHBOARD_BEAUTIFY_PRESETS.filter((preset) => (
    resolveDashboardThemeRuntime({ layoutMode, themeId: preset.themeId }).id === preset.themeId
  ));
});
function openThemeDrawer() { store.beginThemeTrial(); themeDrawerOpen.value = true; }
async function applyThemeDrawer() {
  store.commitThemeTrial();
  themeDrawerOpen.value = false;
  await handleSaveClick();
}
function cancelThemeDrawer() { store.cancelThemeTrial(); themeDrawerOpen.value = false; }
function applyThemeVisualOverrides(overrides: Record<string, any>) {
  store.applyDashboardVisualOverrides(overrides);
}
function openBeautifyModal() {
  selectedBeautifyPreset.value = store.themeId === "commerce-command-dark"
    ? "vibrant-commerce"
    : store.themeId === "business-management-light"
      ? "business-management"
      : "clear-operations";
  beautifyModalOpen.value = true;
}
function applyBeautifyPreset() {
  store.applyDashboardBeautifyPreset(selectedBeautifyPreset.value);
  beautifyModalOpen.value = false;
  const preset = DASHBOARD_BEAUTIFY_PRESETS.find((item) => item.id === selectedBeautifyPreset.value);
  message.success(`已应用${preset?.label || "所选"}美化方案`);
}
const importStep = ref(0);
const importSearch = ref("");
const analysisTables = ref<any[]>([]);
const selectedAnalysisTable = ref<any>(null);
const selectedCharts = ref<string[]>([]);
const importing = ref(false);
const keyLoading = ref(false);
const listLoading = ref(false);
const chartAssetsForImport = ref<AnalysisChartAsset[]>([]);
const chartStepsForImport = ref<any[]>([]);
const draggedAnalysisChart = ref<any>(null);
const editingPageId = ref("");
const editingPageName = ref("");

const canvasWrapper = ref<HTMLElement>();
const canvasWorkbenchRef = ref<HTMLElement>();
const canvasGridRef = ref<HTMLElement>();
const dragGuide = ref<{ x?: number; y?: number } | null>(null);
const componentTransformStarts = new Map<string, ComponentRect>();
const simpleImage = false;
const viewportWidth = ref(1280);
const viewportHeight = ref(720);
const manualCanvasZoom = ref<number | null>(null);
const customCanvasZoomPercent = ref(100);
const zoomOptions = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const fitCanvasScale = computed(() => {
  const availableWidth = Math.max(320, viewportWidth.value - 88);
  const availableHeight = Math.max(260, viewportHeight.value - 56);
  const widthScale = availableWidth / (store.canvasStyle.width || 1920);
  const heightScale = availableHeight / (store.canvasStyle.height || 1080);
  return Math.min(1, Math.max(0.1, Math.min(widthScale, heightScale)));
});
const canvasScale = computed(() => manualCanvasZoom.value ?? fitCanvasScale.value);
const selectedChartReadability = computed(() => {
  const component = store.curComponent;
  if (!component || component.innerType !== 'chart') return null;
  const frame = resolveDashboardComponentFrame(component, store.canvasStyle.grid);
  return resolveChartEditorReadability({
    width: frame.width,
    height: frame.height,
    editorViewportScale: canvasScale.value,
  });
});

watch(canvasScale, (scale) => {
  customCanvasZoomPercent.value = Math.round(scale * 100);
}, { immediate: true });

function normalizeCanvasZoom(value: number) {
  return Math.min(4, Math.max(0.1, Number(value.toFixed(2))));
}

function handleCanvasZoomChange(value: string | number) {
  if (value === "fit") {
    manualCanvasZoom.value = null;
    nextTick(refreshViewport);
    return;
  }
  manualCanvasZoom.value = normalizeCanvasZoom(Number(value) || fitCanvasScale.value);
}

function handleCustomCanvasZoomInput(value: number | null) {
  const nextValue = Number(value);
  if (Number.isFinite(nextValue)) customCanvasZoomPercent.value = Math.round(nextValue);
}

function handleCustomCanvasZoomCommit() {
  const percent = Number(customCanvasZoomPercent.value);
  const fallbackPercent = Math.round(canvasScale.value * 100);
  const nextPercent = Number.isFinite(percent) && percent > 0 ? percent : fallbackPercent;
  const nextScale = normalizeCanvasZoom(nextPercent / 100);
  manualCanvasZoom.value = nextScale;
  customCanvasZoomPercent.value = Math.round(nextScale * 100);
}

function zoomCanvas(direction: -1 | 1) {
  const current = canvasScale.value;
  const nextOption = direction > 0
    ? zoomOptions.find((option) => option > current + 0.005)
    : [...zoomOptions].reverse().find((option) => option < current - 0.005);
  manualCanvasZoom.value = normalizeCanvasZoom(nextOption ?? current + direction * 0.1);
}

async function focusSelectedChartAtActualSize() {
  const componentId = store.curComponent?.innerType === 'chart' ? store.curComponent.id : '';
  if (!componentId) return;
  manualCanvasZoom.value = 1;
  await nextTick();
  await nextTick();
  const component = Array.from(canvasGridRef.value?.querySelectorAll<HTMLElement>('[data-component-id]') || [])
    .find((element) => element.dataset.componentId === componentId);
  component?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
  component?.focus({ preventScroll: true });
}

const canvasScalerStyle = computed(() => {
  const s = store.canvasStyle;
  const w = s.width || 1920;
  const h = s.height || 1080;
  return {
    width: w + "px",
    height: h + "px",
    transform: "scale(" + canvasScale.value + ")",
    transformOrigin: "top left",
  };
});
const canvasGridStyle = computed(() => {
  const s = store.canvasStyle;
  const w = s.width || 1920;
  const h = s.height || 1080;
  return {
    width: w + "px", height: h + "px",
    backgroundColor: s.backgroundColor || "#f0f2f5",
    position: "relative" as const,
    overflow: "hidden",
  };
});

const scaledCanvasBoxStyle = computed(() => ({
  width: (store.canvasStyle.width || 1920) * canvasScale.value + "px",
  height: (store.canvasStyle.height || 1080) * canvasScale.value + "px",
}));
const rulerTopTicks = computed(() => buildRulerTicks(store.canvasStyle.width || 1920));
const rulerLeftTicks = computed(() => buildRulerTicks(store.canvasStyle.height || 1080));
const dragGuideStyle = computed(() => ({
  x: dragGuide.value?.x != null ? { left: dragGuide.value.x + "px" } : null,
  y: dragGuide.value?.y != null ? { top: dragGuide.value.y + "px" } : null,
}));
let canvasResizeObserver: ResizeObserver | null = null;

const filteredAnalysisTables = computed(() => {
  if (!importSearch.value) return analysisTables.value;
  const kw = importSearch.value.toLowerCase();
  return analysisTables.value.filter((t: any) =>
    (t.tableCode || "").toLowerCase().includes(kw) ||
    (t.tableName || "").toLowerCase().includes(kw)
  );
});
const filteredChartStepsForImport = computed(() => {
  const kw = importSearch.value.trim().toLowerCase();
  if (!kw) return chartStepsForImport.value;
  return chartStepsForImport.value.filter((chart: any) => {
    const cfg = chart.config || {};
    return [
      chart.title,
      chart.displayName,
      chart.chartType,
      cfg.title,
      cfg.chartType,
      ...(chart.outputFields || []),
    ].some((value) => String(value || '').toLowerCase().includes(kw));
  });
});
const allChartStepIds = computed(() => chartStepsForImport.value.map((chart: any) => chart.stepId).filter(Boolean));
const allChartsSelected = computed(() => allChartStepIds.value.length > 0 && allChartStepIds.value.every((id: string) => selectedCharts.value.includes(id)));
const allRegistryComponents = computed(() => getComponentListWithKey());
const filterComponents = computed(() => allRegistryComponents.value.filter((c: any) => c.category === 'filter'));
const basicComponents = computed(() => allRegistryComponents.value.filter((c: any) => c.category !== 'chart' && c.category !== 'filter'));

async function goBack() {
  const context = consumeFocusReturnContext(
    window.sessionStorage,
    "analysis",
    "/dashboard-center/dashboards",
  );
  await router.push(context.path);
  await nextTick();
  window.requestAnimationFrame(() => window.scrollTo(context.scrollX, context.scrollY));
}

function buildRulerTicks(length: number) {
  const ticks: number[] = [];
  for (let value = 0; value <= length; value += 100) ticks.push(value);
  return ticks;
}

function canvasUnitSize(style = store.canvasStyle) {
  const grid = (style.grid || 10) * 2;
  return {
    width: Math.max(1, Math.floor((style.width || 1920) / grid)),
    height: Math.max(1, Math.floor((style.height || 1080) / grid)),
  };
}

function clampComponentToCanvas(comp: EditorComponent, style = store.canvasStyle) {
  const bounds = canvasUnitSize(style);
  comp.sizeX = Math.min(Math.max(4, Number(comp.sizeX || 4)), bounds.width);
  comp.sizeY = Math.min(Math.max(4, Number(comp.sizeY || 4)), bounds.height);
  comp.x = Math.min(Math.max(0, Number(comp.x || 0)), Math.max(0, bounds.width - comp.sizeX));
  comp.y = Math.min(Math.max(0, Number(comp.y || 0)), Math.max(0, bounds.height - comp.sizeY));
  return comp;
}

function currentCanvasUnits() {
  return canvasUnitSize(store.canvasStyle);
}

function currentPageLayoutRects(): DashboardLayoutRect[] {
  return store.currentPageComponents.map((item) => ({
    x: item.x,
    y: item.y,
    sizeX: item.sizeX,
    sizeY: item.sizeY,
  }));
}

function warnSkippedCharts(count: number) {
  if (count <= 0) return;
  message.warning("画布空间不足，" + count + " 个图表未添加，以避免覆盖已有组件");
}

function placeComponentSafely(
  comp: EditorComponent,
  options: { startX?: number; startY?: number; gap?: number } = {},
) {
  clampComponentToCanvas(comp);
  const placed = placeDashboardComponentWithoutOverlap(
    currentPageLayoutRects(),
    comp,
    currentCanvasUnits(),
    { startX: options.startX ?? comp.x, startY: options.startY ?? comp.y, gap: options.gap ?? 0 },
  );
  if (!placed) return null;
  Object.assign(comp, placed);
  return clampComponentToCanvas(comp);
}

function handleDragGuide(guide: { x?: number; y?: number } | null) {
  dragGuide.value = guide;
}

function handleComponentTransformStart(
  componentId: string,
  payload: { rect: ComponentRect },
) {
  componentTransformStarts.set(componentId, { ...payload.rect });
}

function handleComponentTransformEnd(
  componentId: string,
  _payload: { rect: ComponentRect },
) {
  const start = componentTransformStarts.get(componentId);
  componentTransformStarts.delete(componentId);
  if (!start) return;
  store.commitComponentTransform(componentId, start);
}

async function handlePreview() {
  if (!store.dashboardId) { message.warning("请先保存看板"); return; }
  try {
    if (store.isDirty || dashboardDraftPersistence.hasPending()) await flushDashboardDraft();
    await router.push("/dashboard-center/dashboards/" + store.dashboardId + "/preview");
  } catch (error: any) {
    notifySaveFailure(error);
  }
}

function selectComponent(comp: EditorComponent, e?: MouseEvent) {
  if (e) e.stopPropagation();
  const idx = store.componentData.findIndex(c => c.id === comp.id);
  store.setCurComponent({ component: comp, index: idx });
}

function onCanvasComponentSelect(el: EditorComponent) {
  selectComponent(el);
}

function locateLinkageComponent(componentId: string) {
  const comp = store.componentData.find((item) => item.id === componentId || item.componentCode === componentId);
  if (!comp) {
    message.warning("组件不存在或已被删除");
    return;
  }
  const pageId = comp.pageId || "page_1";
  if (pageId !== store.currentPageId) store.switchPage(pageId);
  nextTick(() => {
    store.setCurComponent({ component: comp, index: store.componentData.findIndex((item) => item.id === comp.id) });
  });
}

function onDragStart(e: DragEvent, comp: any) {
  e.dataTransfer!.setData("componentKey", comp.registryKey || comp.innerType);
}

function onAnalysisChartDragStart(e: DragEvent, chart: any) {
  draggedAnalysisChart.value = chart;
  e.dataTransfer!.setData("analysisChartStepId", chart.stepId || "");
}

function onCanvasDrop(e: DragEvent) {
  const chartStepId = e.dataTransfer!.getData("analysisChartStepId");
  if (chartStepId && draggedAnalysisChart.value) {
    const comp = createImportedChartComponent(draggedAnalysisChart.value);
    if (comp) {
      if (placeComponentAtEvent(comp, e)) store.addComponent(comp);
      else warnSkippedCharts(1);
    }
    draggedAnalysisChart.value = null;
    return;
  }
  const key = e.dataTransfer!.getData("componentKey");
  if (!key) return;
  const comp = createComponent(key);
  if (comp) {
    if (placeComponentAtEvent(comp, e)) store.addComponent(comp);
    else message.warning("画布空间不足，该组件未添加，以避免覆盖已有组件");
  }
}

function placeComponentAtEvent(comp: EditorComponent, e: DragEvent) {
  if (!canvasGridRef.value) return placeComponentSafely(comp);
  const rect = canvasGridRef.value.getBoundingClientRect();
  const grid = store.canvasStyle.grid * 2;
  comp.x = Math.max(0, Math.floor((e.clientX - rect.left) / (grid * canvasScale.value)));
  comp.y = Math.max(0, Math.floor((e.clientY - rect.top) / (grid * canvasScale.value)));
  return placeComponentSafely(comp, { startX: comp.x, startY: comp.y, gap: 0 });
}

function addComponent(comp: any) {
  const key = comp.registryKey || comp.innerType;
  const instance = createComponent(key);
  if (!instance) return;
  if (placeComponentSafely(instance, { startX: instance.x, startY: instance.y, gap: 0 })) {
    store.addComponent(instance);
  } else {
    message.warning("画布空间不足，该组件未添加，以避免覆盖已有组件");
  }
}

function handleKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); store.undo(); }
  if ((e.ctrlKey || e.metaKey) && e.key === "y") { e.preventDefault(); store.redo(); }
}

function startPageRename(pageId: string, name: string) {
  editingPageId.value = pageId;
  editingPageName.value = name;
  nextTick(() => {
    const input = document.querySelector<HTMLInputElement>(".page-rename-input");
    input?.focus();
    input?.select();
  });
}

function confirmPageRename() {
  if (!editingPageId.value) return;
  const nextName = editingPageName.value.trim();
  if (nextName) store.renamePage(editingPageId.value, nextName);
  editingPageId.value = "";
  editingPageName.value = "";
}

function cancelPageRename() {
  editingPageId.value = "";
  editingPageName.value = "";
}

function refreshViewport() {
  const rect = canvasWorkbenchRef.value?.getBoundingClientRect() || canvasWrapper.value?.getBoundingClientRect();
  viewportWidth.value = rect?.width ? Math.floor(rect.width) : window.innerWidth;
  viewportHeight.value = rect?.height ? Math.floor(rect.height) : Math.max(260, window.innerHeight - 140);
}

async function ensureAnalysisTablesLoaded() {
  if (analysisTables.value.length > 0 || listLoading.value) return;
  listLoading.value = true;
  try {
    const result = await get<any>("/api/admin/analysis-tables?pageNo=1&pageSize=100");
    analysisTables.value = result.list || [];
  } catch {
    analysisTables.value = [];
    message.warning("加载分析表列表失败，请检查网络或后端服务");
  } finally {
    listLoading.value = false;
  }
}

function onAnalysisPopoverOpen(open: boolean) {
  if (open) ensureAnalysisTablesLoaded();
}

function clonePlain<T>(value: T): T {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

function chartMeasureToFieldConfig(measure: any) {
  if (!measure) return null;
  if (measure.kind === 'ratio') {
    return {
      field: measure.id,
      displayName: measure.displayName,
      aggregation: 'SUM',
      metricKind: 'ratio',
      numeratorField: measure.numerator?.field,
      denominatorField: measure.denominator?.field,
      numeratorAggregation: measure.numerator?.aggregation,
      denominatorAggregation: measure.denominator?.aggregation,
      ratioMultiplier: measure.multiplier,
      unit: measure.format?.unit,
      unitSuffix: measure.format?.unitSuffix,
      decimalPlaces: measure.format?.decimalPlaces,
      color: measure.color,
      colorOpacity: measure.colorOpacity,
    };
  }
  return {
    field: measure.field,
    displayName: measure.displayName,
    aggregation: measure.aggregation || 'SUM',
    unit: measure.format?.unit,
    unitSuffix: measure.format?.unitSuffix,
    decimalPlaces: measure.format?.decimalPlaces,
    color: measure.color,
    colorOpacity: measure.colorOpacity,
  };
}

function resolveAnalysisChartAssetTitle(asset: AnalysisChartAsset): string {
  const spec = asset.chartSpec || {};
  return String(asset.title || asset.displayName || spec.title || asset.sourceRef?.analysisStepId || '未命名图表').trim() || '未命名图表';
}

function chartAssetToViewConfig(asset: AnalysisChartAsset, fallbackDatasetId?: string): any {
  const chartSpecSnapshot = chartSpecForNewWrite(asset.chartSpec);
  const spec = chartSpecSnapshot;
  const queryPlan = asset.queryPlan || {};
  const sourceRef = asset.sourceRef;
  const assetTitle = resolveAnalysisChartAssetTitle(asset);
  const dimensions = (spec.dimensions || []).map((dimension: any) => dimension.field).filter(Boolean);
  const measures = (spec.measures || []).map(chartMeasureToFieldConfig).filter(Boolean);
  const measureById = new Map<string, any>();
  (spec.measures || []).forEach((measure: any, index: number) => {
    const config = measures[index];
    if (!config) return;
    [measure.id, measure.field, config.field].filter(Boolean).forEach((key) => measureById.set(String(key), config));
  });
  const pickMeasures = (ids: unknown) => (Array.isArray(ids) ? ids : [])
    .map((id) => measureById.get(String(id)))
    .filter(Boolean)
    .map((item) => clonePlain(item));
  const yFields = pickMeasures(spec.encodings?.y).length ? pickMeasures(spec.encodings?.y) : measures.map((item) => clonePlain(item));
  const barMeasures = pickMeasures(spec.encodings?.bar);
  const lineMeasures = pickMeasures(spec.encodings?.line);
  const metricItems = pickMeasures(spec.encodings?.metrics);
  const tableFields = Array.isArray(asset.outputFields) && asset.outputFields.length
    ? [...asset.outputFields]
    : [...dimensions, ...measures.map((item: any) => item.field)].filter(Boolean);
  const visualDefaults = chartVisualSpecForNewWrite(asset.visualDefaults || spec.visual || {});
  const queryPlanSnapshot = clonePlain(asset.queryPlan);
  const specDataSource = spec.dataSource || {};
  const specInputNodeId = 'inputNodeId' in specDataSource ? specDataSource.inputNodeId : undefined;
  return {
    datasetId: spec.dataSource?.datasetId || fallbackDatasetId || '',
    analysisTableId: sourceRef.analysisTableId,
    analysisStepId: sourceRef.analysisStepId,
    inputNodeId: queryPlan.inputNodeId || specInputNodeId || undefined,
    chartInputNodeId: queryPlan.inputNodeId || specInputNodeId || undefined,
    sourceRef: {
      kind: 'analysisChart',
      analysisTableId: sourceRef.analysisTableId,
      analysisStepId: sourceRef.analysisStepId,
      chartAssetId: sourceRef.chartAssetId,
      sourceRevision: sourceRef.sourceRevision,
      sourceFingerprint: sourceRef.sourceFingerprint,
    },
    chartAssetId: sourceRef.chartAssetId,
    sourceRevision: sourceRef.sourceRevision,
    sourceFingerprint: sourceRef.sourceFingerprint,
    sourceDisplayName: asset.displayName || asset.title || assetTitle,
    fieldsLockedInDashboard: true,
    chartSpec: chartSpecSnapshot,
    queryPlan: queryPlanSnapshot,
    chartSpecSnapshot: chartSpecSnapshot,
    queryPlanSnapshot: queryPlanSnapshot,
    dashboardOverrides: {
      titleOverride: assetTitle,
      visual: clonePlain(visualDefaults),
      lockSourceRevision: false,
    },
    dashboardVisualOverrides: {
      visual: clonePlain(visualDefaults),
    },
    chartType: asset.chartType || spec.chartType || 'bar',
    bubbleSizeField: spec.encodings?.size,
    title: assetTitle,
    xField: dimensions,
    yFields,
    metricItems: metricItems.length ? metricItems : (asset.chartType === 'metricCard' ? yFields : undefined),
    metricCardLayout: spec.visual?.metric?.layout || 'hero-support',
    barMeasures: barMeasures.length ? barMeasures : (asset.chartType === 'bar' || asset.chartType === 'horizontalBar' || asset.chartType === 'funnel' ? yFields : []),
    lineMeasures: lineMeasures.length ? lineMeasures : (asset.chartType === 'line' || asset.chartType === 'area' || asset.chartType === 'miniTrend' ? yFields : []),
    tableFields,
    yAggregations: measures.reduce((acc: Record<string, string>, item: any) => {
      if (item.field) acc[item.field] = item.aggregation || 'SUM';
      return acc;
    }, {}),
    legendField: '',
    aggregation: measures[0]?.aggregation || 'SUM',
    filters: clonePlain(queryPlan.filters || []),
    customStyle: clonePlain(visualDefaults),
    showGridLines: spec.visual?.axis?.showGrid !== false,
    softenAxisLines: spec.visual?.axis?.softenAxis !== false,
    roundedBars: spec.visual?.bar?.radius != null,
    gaugeDisplayMode: 'value',
    gaugePercentLabel: '完成率',
  };
}

function chartAssetToImportItem(asset: AnalysisChartAsset, fallbackDatasetId?: string) {
  const viewConfig = chartAssetToViewConfig(asset, fallbackDatasetId);
  const assetTitle = resolveAnalysisChartAssetTitle(asset);
  return {
    ...asset,
    sourceAsset: asset,
    stepId: asset.sourceRef.analysisStepId,
    inputNodeId: viewConfig.inputNodeId,
    chartType: asset.chartType,
    config: {
      ...viewConfig,
      title: assetTitle,
      chartType: asset.chartType,
    },
  };
}

function fallbackChartStepsFromDetail(detail: any) {
  return extractChartStepsFromFlowConfig(detail.flowConfig || []);
}

async function loadChartAssetsForTable(detail: any) {
  const assets = await getAnalysisChartAssets(detail.id);
  chartAssetsForImport.value = assets;
  chartStepsForImport.value = assets.map((asset) => chartAssetToImportItem(asset, detail.datasetId));
}

async function selectAnalysisTableForPanel(table: any) {
  keyLoading.value = true;
  try {
    const detail = await get<any>('/api/admin/analysis-tables/' + table.id);
    selectedAnalysisTable.value = detail;
    await loadChartAssetsForTable(detail);
  } catch {
    selectedAnalysisTable.value = table;
    chartAssetsForImport.value = [];
    chartStepsForImport.value = [];
    message.warning("加载分析表详情失败");
  } finally {
    keyLoading.value = false;
  }
}

function resetAnalysisPanel() {
  selectedAnalysisTable.value = null;
  selectedCharts.value = [];
  chartAssetsForImport.value = [];
  chartStepsForImport.value = [];
}

function selectAllImportCharts() {
  selectedCharts.value = [...allChartStepIds.value];
}

function clearImportCharts() {
  selectedCharts.value = [];
}

// 步骤摘要：用于图表导入时的默认标签
function getStepLabel(step: any): string {
  switch (step.stepType) {
    case 'filter': return (step.config || {} as any).field ? ((step.config || {} as any).field + ' ' + (step.config || {} as any).operator + ' ' + (step.config || {} as any).value) : '未配置';
    case 'groupBy': return ((step.config || {} as any).groupFields || []).length ? '分组: ' + ((step.config || {} as any).groupFields || []).join(',') : '未配置';
    case 'chart': return (step.config || {} as any).title || '图表';
    default: return '未配置';
  }
}



function chartTypeLabel(ct: string): string {
  const map: Record<string, string> = {
    bar: "柱状图", line: "折线图", area: "面积趋势图", pie: "饼图", funnel: "漏斗图", scatter: "散点图", bubble: "气泡图",
    horizontalBar: "条形图", combo: "柱折线组合图", gauge: "进度环",
    gaugeFull: "刻度盘仪表", metricCard: "指标卡", table: "表格", miniTrend: "迷你趋势图"
  };
  return map[ct] || ct || "未知";
}

function chartTypeShortLabel(ct: string): string {
  const map: Record<string, string> = {
    bar: "柱",
    line: "线",
    area: "面",
    pie: "饼",
    funnel: "斗",
    scatter: "散",
    bubble: "泡",
    horizontalBar: "条",
    combo: "组",
    gauge: "环",
    gaugeFull: "仪",
    metricCard: "卡",
    table: "表",
    miniTrend: "趋",
  };
  return map[ct] || "图";
}

function chartAssetFieldSummary(chart: any): string {
  const fields = Array.isArray(chart.outputFields) ? chart.outputFields : [];
  if (fields.length > 0) return fields.slice(0, 3).join(" / ") + (fields.length > 3 ? " 等" : "");
  const cfg = chart.config || {};
  const x = Array.isArray(cfg.xField) ? cfg.xField : [];
  const y = Array.isArray(cfg.yFields) ? cfg.yFields.map((item: any) => typeof item === 'string' ? item : item?.field).filter(Boolean) : [];
  const fallback = [...x, ...y].filter(Boolean);
  return fallback.slice(0, 3).join(" / ") || "字段已锁定";
}

function chartReferenceCount(chart: any): number {
  return Number(chart.referenceCount ?? chart.sourceAsset?.referenceCount ?? 0) || 0;
}

function isChartAssetImported(chart: any): boolean {
  const assetId = String(chart.sourceRef?.chartAssetId || chart.sourceAsset?.sourceRef?.chartAssetId || chart.chartAssetId || "").trim();
  const stepId = String(chart.stepId || chart.sourceRef?.analysisStepId || "").trim();
  return store.componentData.some((component: any) => {
    const config = component.viewConfig || {};
    return (assetId && String(config.sourceRef?.chartAssetId || config.chartAssetId || "") === assetId) ||
      (stepId && String(config.analysisStepId || "") === stepId);
  });
}

function importChartTypeTone(ct: string): 'primary' | 'success' | 'warning' {
  if (ct === 'bar' || ct === 'horizontalBar' || ct === 'combo') return 'primary';
  if (ct === 'line' || ct === 'scatter') return 'success';
  return 'warning';
}

function chartDefToViewConfig(step: any, datasetId: string, analysisTableId?: string): any {
  const sourceAsset = (step.sourceAsset || (step.sourceRef && step.chartSpec && step.queryPlan ? step : null)) as AnalysisChartAsset | null;
  if (sourceAsset) return chartAssetToViewConfig(sourceAsset, datasetId);
  const cfg = step.config || step;
  const canonical = normalizeAnalysisChartDefinition({
    analysisTableId,
    analysisStepId: step.stepId,
    datasetId,
    sourceRevision: step.sourceRevision,
    step,
  });
  const roles = cfg.roles || {};
  const chartType = cfg.chartType || "bar";
  const axisChartTypes = ["bar", "line", "area", "horizontalBar", "combo", "funnel", "scatter", "bubble", "miniTrend"];
  const toMeasure = (y: any) => {
    if (!y) return null;
    if (typeof y === "string") return { field: y, aggregation: "SUM" };
    if (!y.field) return null;
    return {
      field: y.field,
      displayName: y.displayName,
      aggregation: y.aggregation || "SUM",
      metricKind: y.metricKind,
      numeratorField: y.numeratorField,
      denominatorField: y.denominatorField,
      numeratorAggregation: y.numeratorAggregation,
      denominatorAggregation: y.denominatorAggregation,
      ratioMultiplier: y.ratioMultiplier,
      color: y.color,
      colorOpacity: y.colorOpacity,
      unit: y.unit,
      unitSuffix: y.unitSuffix,
      valuePrefix: y.valuePrefix ?? y.prefix,
      valueSuffix: y.valueSuffix ?? y.suffix,
      decimalPlaces: y.decimalPlaces,
    };
  };
  const oldYFields = (cfg.yFields || []).map(toMeasure).filter(Boolean);
  let xField: string[] = [];
  let yFields: any[] = [];
  let barMeasures: any[] = [];
  let lineMeasures: any[] = [];
  let tableFields: string[] = [];
  let metricItems: any[] = [];
  let metricCardLayout = 'hero-support';
  let metricCardSchemaVersion: 2 | undefined;
  if (axisChartTypes.includes(chartType)) {
    xField = roles.dimension ? [roles.dimension] : (Array.isArray(cfg.xField) ? cfg.xField : (cfg.xField ? [cfg.xField] : []));
    if (chartType === "combo") {
      const normalized = normalizeChartViewConfig({
        chartType,
        xField,
        yFields: ((roles.measures || []).length > 0 ? roles.measures : oldYFields).map(toMeasure).filter(Boolean),
        barMeasures: (roles.barMeasures || cfg.barMeasures || []).map(toMeasure).filter(Boolean),
        lineMeasures: (roles.lineMeasures || cfg.lineMeasures || []).map(toMeasure).filter(Boolean),
        barGap: cfg.barGap,
        barCategoryGap: cfg.barCategoryGap,
        xAxisName: cfg.xAxisName,
        leftYAxisName: cfg.leftYAxisName,
        rightYAxisName: cfg.rightYAxisName,
      });
      barMeasures = normalized.barMeasures;
      lineMeasures = normalized.lineMeasures;
      yFields = normalized.yFields;
    } else {
      yFields = ((roles.measures || []).map(toMeasure).filter(Boolean));
      barMeasures = chartType === "bar" || chartType === "horizontalBar" || chartType === "funnel" ? [...yFields] : [];
      lineMeasures = chartType === "line" || chartType === "area" || chartType === "miniTrend" ? [...yFields] : [];
    }
  } else if (chartType === "pie") {
    xField = roles.category ? [roles.category] : (Array.isArray(cfg.xField) ? cfg.xField : (cfg.xField ? [cfg.xField] : []));
    yFields = [toMeasure(roles.value)].filter(Boolean);
  } else if (chartType === "metricCard") {
    const normalizedMetricCard = normalizeMetricCardConfig({
      metricItems: cfg.metricItems,
      yFields: oldYFields,
      roles,
      metricCardLayout: cfg.metricCardLayout,
      metricCardSchemaVersion: cfg.metricCardSchemaVersion,
    });
    metricItems = normalizedMetricCard.metricItems.map(toMeasure).filter(Boolean);
    metricCardLayout = normalizedMetricCard.metricCardLayout;
    metricCardSchemaVersion = normalizedMetricCard.schemaVersion === 2 ? 2 : undefined;
    yFields = metricItems;
    cfg.metricItems = metricItems;
  } else if (chartType === "gauge" || chartType === "gaugeFull") {
    yFields = [toMeasure(roles.currentValue), toMeasure(roles.targetValue)].filter(Boolean);
  } else if (chartType === "table") {
    tableFields = Array.isArray(roles.tableFields) ? roles.tableFields.filter(Boolean) : [];
  }
  if (yFields.length === 0) yFields = oldYFields;
  if (tableFields.length === 0 && chartType === "table") {
    tableFields = [...xField, ...yFields.map((y: any) => y.field)].filter(Boolean);
  }
  const valueFormat = dashboardValueConfigFromAnalysis(cfg, yFields);
  const primaryValueFormat = yFields[0] || {};
  return {
    datasetId: canonical.datasetId || datasetId,
    analysisTableId: analysisTableId || null,
    analysisStepId: canonical.analysisStepId || step.stepId || null,
    inputNodeId: step.inputNodeId || canonical.inputNodeId || undefined,
    chartInputNodeId: step.inputNodeId || canonical.inputNodeId || undefined,
    sourceTableName: cfg.sourceTableName || undefined,
    chartType: canonical.chartType || chartType,
    title: canonical.title || cfg.title || "未命名图表",
    xField: canonical.xField.length ? canonical.xField : xField,
    yFields: canonical.yFields.length ? canonical.yFields : yFields,
    metricItems: canonical.metricItems.length ? canonical.metricItems : (chartType === 'metricCard' ? metricItems : undefined),
    metricCardLayout: metricCardLayout || canonical.metricCardLayout,
    metricCardSchemaVersion: metricCardSchemaVersion,
    barMeasures: canonical.barMeasures.length ? canonical.barMeasures : barMeasures,
    lineMeasures: canonical.lineMeasures.length ? canonical.lineMeasures : lineMeasures,
    tableFields: canonical.tableFields.length ? canonical.tableFields : tableFields,
    yAggregations: (canonical.yFields.length ? canonical.yFields : yFields).reduce((acc: any, y: any) => { acc[y.field] = y.aggregation || 'SUM'; return acc; }, {}) as any,
    legendField: cfg.legendField || "",
    aggregation: (canonical.yFields[0] || yFields[0])?.aggregation || "SUM",
    lineSmooth: cfg.lineSmooth !== false,
    ...valueFormat,
    valuePrefix: valueFormat.valuePrefix || primaryValueFormat.valuePrefix || '',
    valueSuffix: valueFormat.valueSuffix || primaryValueFormat.valueSuffix || '',
    maxValue: cfg.maxValue ?? null,
    gaugeDisplayMode: cfg.gaugeDisplayMode || 'value',
    gaugePercentLabel: cfg.gaugePercentLabel || '完成率',
    filters: cfg.filters || [],
    showGridLines: cfg.showGridLines !== false,
    labelPosition: cfg.labelPosition || 'auto',
    xAxisName: cfg.xAxisName || '',
    leftYAxisName: cfg.leftYAxisName || '',
    rightYAxisName: cfg.rightYAxisName || '',
    barGap: cfg.barGap ?? '30%',
    barCategoryGap: cfg.barCategoryGap ?? '20%',
    customStyle: cfg.customStyle || {},
  };
}

function createImportedChartComponent(step: any): EditorComponent | null {
  const at = selectedAnalysisTable.value;
  if (!at || !step) return null;
  const cfg = step.config || {};
  const chartTypeKey: Record<string, string> = {
    bar: "chart-bar",
    line: "chart-line",
    area: "chart-area",
    pie: "chart-pie",
    funnel: "chart-funnel",
    scatter: "chart-scatter",
    bubble: "chart-bubble",
    horizontalBar: "chart-horizontalBar",
    combo: "chart-combo",
    miniTrend: "chart-miniTrend",
    gauge: "chart-gauge",
    gaugeFull: "chart-gaugeFull",
    metricCard: "chart-metricCard",
    table: "chart-table",
  };
  const comp = createComponent(chartTypeKey[cfg.chartType] || "chart-bar");
  if (!comp) return null;
  comp.viewConfig = chartDefToViewConfig(step, at.datasetId, at.id);
  comp.label = cfg.title || getStepLabel(step);
  return comp;
}

function staggerImportedComponent(comp: EditorComponent, index: number) {
  return placeComponentSafely(comp, { startX: comp.x || 2, startY: comp.y || 2 + index * comp.sizeY, gap: 0 });
}

function arrangeImportedChartComponents(components: EditorComponent[]) {
  const normalized = components.map((comp) => clampComponentToCanvas(comp));
  const arranged = arrangeImportedComponents(
    currentPageLayoutRects(),
    normalized,
    currentCanvasUnits(),
    { startX: 2, startY: 2, gap: 0 },
  );
  return {
    placed: arranged.placed.map((comp) => clampComponentToCanvas(comp)),
    skipped: arranged.skipped,
  };
}

function addAnalysisChart(step: any) {
  const comp = createImportedChartComponent(step);
  if (!comp) return;
  const placed = staggerImportedComponent(comp, 0);
  if (!placed) {
    warnSkippedCharts(1);
    return;
  }
  store.addComponent(placed);
}

function addAllAnalysisCharts() {
  const steps = chartStepsForImport.value || [];
  const candidates = steps.map((step: any) => createImportedChartComponent(step)).filter(Boolean) as EditorComponent[];
  const arranged = arrangeImportedChartComponents(candidates);
  arranged.placed.forEach((comp) => store.addComponent(comp));
  if (arranged.placed.length > 0) message.success("已添加 " + arranged.placed.length + " 个图表");
  warnSkippedCharts(arranged.skipped.length);
}


async function handlePublish() {
  if (!store.dashboardId) { message.error("请先保存看板"); return; }
  publishing.value = true;
  try {
    const saved = await flushDashboardDraft();
    await publishDashboard(store.dashboardId, saved.configRevision);
    publishStatus.value = "published";
    message.success("发布成功");
  } catch (error: any) {
    if (error?.response?.status === 409) notifySaveFailure(error);
    else message.error(error?.message || "发布失败");
  } finally {
    publishing.value = false;
  }
}

async function openImportModal() {
  showImportModal.value = true;
  importStep.value = 0;
  importSearch.value = "";
  selectedAnalysisTable.value = null;
  chartAssetsForImport.value = [];
  chartStepsForImport.value = [];
  selectedCharts.value = [];
  await ensureAnalysisTablesLoaded();
}

async function onSelectAnalysisTable(keys: string[]) {
  if (keys.length > 0) {
    keyLoading.value = true;
    try {
      const detail = await get<any>('/api/admin/analysis-tables/' + keys[0]);
      selectedAnalysisTable.value = detail;
      await loadChartAssetsForTable(detail);
    } catch {
      message.warning("加载分析表详情失败，仅展示基础信息");
      selectedAnalysisTable.value = analysisTables.value.find((t: any) => t.id === keys[0]);
      chartAssetsForImport.value = [];
      chartStepsForImport.value = [];
    } finally {
      keyLoading.value = false;
    }
    importStep.value = 1;
    selectedCharts.value = [];
  }
}

function goBackToTableList() {
  keyLoading.value = false;
  importStep.value = 0;
  selectedAnalysisTable.value = null;
  chartAssetsForImport.value = [];
  chartStepsForImport.value = [];
}

async function handleImportCharts() {
  if (!selectedAnalysisTable.value || selectedCharts.value.length === 0) return;
  importing.value = true;
  try {
    const steps = chartStepsForImport.value;
    const candidates: EditorComponent[] = [];
    for (const stepId of selectedCharts.value) {
      const step = steps.find((s: any) => s.stepId === stepId);
      if (!step) continue;
      const comp = createImportedChartComponent(step);
      if (!comp) continue;
      candidates.push(comp);
    }
    const arranged = arrangeImportedChartComponents(candidates);
    arranged.placed.forEach((comp) => store.addComponent(comp));
    if (arranged.placed.length > 0) message.success("已导入 " + arranged.placed.length + " 个图表");
    warnSkippedCharts(arranged.skipped.length);
    if (arranged.placed.length > 0 || arranged.skipped.length === 0) showImportModal.value = false;
  } catch (e: any) {
    message.error(e?.message || "导入失败");
  } finally {
    importing.value = false;
  }
}

function buildDashboardConfigPayload(dashboardName: string) {
  const components = store.componentData.map(component => ({
    componentCode: component.id,
    componentType: component.innerType,
    title: component.label,
    ...component,
  }));
  return {
    dashboardName,
    layout: components.map(component => ({
      componentCode: component.id,
      x: component.x,
      y: component.y,
      width: component.sizeX * store.canvasStyle.grid * 2,
      height: component.sizeY * store.canvasStyle.grid * 2,
      zIndex: 1,
    })),
    components,
    canvasStyle: store.canvasStyle,
    filters: [],
    interactions: [],
    drilldowns: [],
    pages: store.pages.map((page, index) => ({
      id: page.id,
      name: page.name || "页面" + (index + 1),
      order: page.order || index + 1,
    })),
    currentPageId: store.currentPageId,
  };
}

function notifySaveFailure(error: any) {
  if (error?.response?.status === 409) {
    store.markRemoteConfigConflict();
    message.error("远端配置已变化，请先合并或重新加载");
    return;
  }
  if (error?.message === "看板名称不能为空") {
    message.warning(error.message);
    return;
  }
  message.error(error?.message || "保存失败");
}

type DashboardDraftSnapshot = {
  dashboardId: string;
  dashboardName: string;
  payload: ReturnType<typeof buildDashboardConfigPayload>;
  businessSnapshot: string;
};

function captureDashboardDraft(): DashboardDraftSnapshot {
  if (!store.dashboardId) throw new Error("请先保存看板");
  const dashboardName = store.dashboardName.trim();
  if (!dashboardName) throw new Error("看板名称不能为空");
  store.dashboardName = dashboardName;
  return {
    dashboardId: store.dashboardId,
    dashboardName,
    payload: JSON.parse(JSON.stringify(buildDashboardConfigPayload(dashboardName))),
    businessSnapshot: store.captureBusinessSnapshot(),
  };
}

async function saveDashboardDraftSnapshot(snapshot: DashboardDraftSnapshot): Promise<DashboardConfigSaveResult> {
  const result = await saveDashboardConfig(
    snapshot.dashboardId,
    snapshot.payload as any,
    store.configRevision,
  );
  store.markSavedRevision(result, snapshot.businessSnapshot);
  liveSync.acknowledgeLocalConfigSave(result);
  return result;
}

async function persistDashboardDraft(): Promise<DashboardConfigSaveResult> {
  const snapshot = captureDashboardDraft();
  return await dashboardDraftPersistence.run(
    () => saveDashboardDraftSnapshot(snapshot),
    snapshot.businessSnapshot,
  );
}

async function flushDashboardDraft(): Promise<DashboardConfigSaveResult> {
  const snapshot = captureDashboardDraft();
  return await dashboardDraftPersistence.flush(
    snapshot.businessSnapshot,
    () => saveDashboardDraftSnapshot(snapshot),
  );
}

async function handleSaveClick() {
  saving.value = true;
  try {
    await persistDashboardDraft();
    message.success("保存成功");
  } catch (error: any) {
    notifySaveFailure(error);
  } finally {
    saving.value = false;
  }
}

function editorPreviewMap(preview: any) {
  const previewMap = new Map<string, any>();
  ((preview as any)?.components || []).forEach((item: any) => {
    [item.id, item.componentCode, item.componentId].filter(Boolean).forEach((key) => previewMap.set(String(key), item));
  });
  return previewMap;
}

function mergeEditorPreviewData(preview: any, componentIds?: string[]) {
  if (preview) store.rememberPreviewSnapshot(store.dashboardId, preview);
  const previewMap = editorPreviewMap(preview);
  const scope = new Set((componentIds || []).map((componentId) => String(componentId || "").trim()).filter(Boolean));
  store.componentData.forEach((component: any) => {
    const componentId = String(component.id || component.componentCode || "");
    if (scope.size > 0 && !scope.has(componentId) && !scope.has(String(component.componentCode || ""))) return;
    component.previewPending = false;
    component.previewData = previewMap.get(componentId) || previewMap.get(String(component.componentCode || "")) || component.previewData || null;
  });
}

async function mergeInitialPreviewDataInBackground(
  request: EditorLoadRequest,
  requestToken: DashboardComponentRequestToken,
  initialComponentIds: string[],
  previewPromise: Promise<unknown>,
) {
  try {
    const preview = await previewPromise;
    if (!canApplyEditorLoad(request)) return;
    const previewComponents = ((preview as any)?.components || []) as Array<Record<string, unknown>>;
    const currentInitialComponentIds = editorRequestCoordinator.currentComponentIdsForRequest(requestToken, initialComponentIds);
    if (currentInitialComponentIds.length === 0) {
      editorRequestCoordinator.discardStaleForComponents(requestToken, initialComponentIds);
      return;
    }
    const currentResponseComponents = editorRequestCoordinator.currentComponentsFromResponse(
      requestToken,
      previewComponents,
      initialComponentIds,
    );
    if (!editorRequestCoordinator.isCurrentForComponents(requestToken, initialComponentIds)) {
      editorRequestCoordinator.discardStaleForComponents(requestToken, initialComponentIds);
    }
    mergeEditorPreviewData({ ...(preview as any), components: currentResponseComponents }, currentInitialComponentIds);
  } catch (error: any) {
    if (!canApplyEditorLoad(request)) return;
    const currentInitialComponentIds = editorRequestCoordinator.currentComponentIdsForRequest(requestToken, initialComponentIds);
    if (currentInitialComponentIds.length === 0) return;
    if (error?.name !== "AbortError") console.error("[DashboardEditor] Initial preview data failed:", error);
    mergeEditorPreviewData(null, currentInitialComponentIds);
  }
}

function currentEditorDataComponentIds(componentIds?: string[]): string[] {
  const explicit = (componentIds || []).map((id) => String(id || "").trim()).filter(Boolean);
  if (explicit.length > 0) return explicit;
  return store.componentData
    .filter((component: any) => component.innerType === "chart" || component.innerType === "metricCard")
    .map((component: any) => String(component.id || component.componentCode || ""))
    .filter(Boolean);
}

function activeEditorLayoutComponents() {
  return store.componentData.filter((component: any) => component.attr?.isShow !== false);
}

function mergeEditorRuntimeChanges(
  previous: DashboardRuntimeChange[],
  next: DashboardRuntimeChange[],
): DashboardRuntimeChange[] {
  const merged = new Map<string, DashboardRuntimeChange>();
  [...previous, ...next].forEach((change) => {
    merged.set(`${change.kind}:${change.componentId || ""}`, change);
  });
  return [...merged.values()];
}

function changedRuntimeRecordKeys(
  next: Record<string, unknown>,
  previous: Record<string, unknown>,
): string[] {
  return [...new Set([...Object.keys(next || {}), ...Object.keys(previous || {})])]
    .filter((key) => JSON.stringify(next?.[key]) !== JSON.stringify(previous?.[key]));
}

function changedFilterValueKeys(
  nextValues: Record<string, unknown>,
  previousValues: Record<string, unknown>,
): string[] {
  const keys = new Set([...Object.keys(nextValues), ...Object.keys(previousValues)]);
  return [...keys].filter((key) => JSON.stringify(nextValues[key]) !== JSON.stringify(previousValues[key]));
}

function editorInteractionRefreshReason(changes: DashboardRuntimeChange[]): DashboardRefreshReason {
  return changes.some((change) => change.kind === "selection") ? "clickLinkage" : "drilldown";
}

function editorInteractionTargetComponentIds(changes: DashboardRuntimeChange[]): string[] {
  const components = activeEditorLayoutComponents();
  const componentIds = new Set<string>();
  changes
    .filter((change) => change.kind === "selection" || change.kind === "drill")
    .forEach((change) => {
      planDashboardRefresh({
        components: components as any,
        currentPageId: store.currentPageId,
        filterValues: store.filterValues,
        chartSelections: store.chartSelections,
        drillStates: store.drillStates,
        reason: change.kind === "selection" ? "clickLinkage" : "drilldown",
        sourceComponentId: change.componentId,
      }).componentIds.forEach((componentId) => componentIds.add(componentId));
    });
  return [...componentIds];
}

function scheduleEditorInteractionRefresh(changes: DashboardRuntimeChange[]) {
  pendingEditorInteractionChanges = mergeEditorRuntimeChanges(pendingEditorInteractionChanges, changes);
  if (editorInteractionRefreshQueued) return;
  editorInteractionRefreshQueued = true;
  const generation = editorInteractionRefreshGeneration;
  requestAnimationFrame(() => queueMicrotask(() => {
    if (generation !== editorInteractionRefreshGeneration) return;
    const changesToApply = pendingEditorInteractionChanges;
    pendingEditorInteractionChanges = [];
    editorInteractionRefreshQueued = false;
    if (!store.dashboardId || changesToApply.length === 0) return;
    const componentIds = editorInteractionTargetComponentIds(changesToApply);
    if (componentIds.length > 0) void refreshEditorData(componentIds, editorInteractionRefreshReason(changesToApply));
  }));
}

function scheduleFilterRefresh(filterComponentIds: string[]) {
  filterComponentIds.forEach((componentId) => pendingFilterComponentIds.add(componentId));
  if (filterRefreshTimer) clearTimeout(filterRefreshTimer);
  const debounceMs = dashboardFilterRefreshDebounceMs(
    activeEditorLayoutComponents() as any[],
    [...pendingFilterComponentIds],
  );
  filterRefreshTimer = setTimeout(() => {
    const changedFilterIds = [...pendingFilterComponentIds];
    pendingFilterComponentIds = new Set<string>();
    filterRefreshTimer = null;
    if (!store.dashboardId || changedFilterIds.length === 0) return;
    const components = activeEditorLayoutComponents();
    const componentIds = planDashboardRefresh({
      components: components as any,
      currentPageId: store.currentPageId,
      filterValues: store.filterValues,
      chartSelections: store.chartSelections,
      drillStates: store.drillStates,
      reason: "filterChange",
      changedFilterIds,
    }).componentIds;
    if (componentIds.length > 0) void refreshEditorData(componentIds, "filterChange");
  }, debounceMs);
}

async function refreshEditorData(componentIds?: string[], refreshReason?: DashboardRefreshReason) {
  const id = store.dashboardId;
  if (!id) return;
  const request: EditorLoadRequest = { id, generation: editorLoadGeneration };
  const targetComponentIds = currentEditorDataComponentIds(componentIds);
  const payload = {
    ...store.buildRuntimePayload(),
    ...(targetComponentIds.length ? { componentIds: targetComponentIds } : {}),
    ...(refreshReason ? { refreshReason } : {}),
  } as any;
  const requestToken = editorRequestCoordinator.beginComponentRequest(targetComponentIds);
  targetComponentIds.forEach((componentId) => {
    const component = store.componentData.find((item: any) => item.id === componentId || item.componentCode === componentId);
    if (component) component.previewPending = true;
  });
  const fingerprint = `${id}:${dashboardRuntimeFingerprint(payload)}`;
  try {
    const preview = await editorRequestCoordinator.runAbortable(
      fingerprint,
      targetComponentIds,
      (signal) => previewDashboard(id, payload, { signal, suppressErrorMessage: true }),
    );
    const currentTargetComponentIds = editorRequestCoordinator.currentComponentIdsForRequest(requestToken, targetComponentIds);
    if (currentTargetComponentIds.length === 0) {
      editorRequestCoordinator.discardStaleForComponents(requestToken, targetComponentIds);
      return;
    }
    const currentResponseComponents = editorRequestCoordinator.currentComponentsFromResponse(
      requestToken,
      ((preview as any)?.components || []) as any[],
      targetComponentIds,
    );
    if (!editorRequestCoordinator.isCurrentForComponents(requestToken, targetComponentIds)) {
      editorRequestCoordinator.discardStaleForComponents(requestToken, targetComponentIds);
    }
    if (!canApplyEditorLoad(request)) return;
    mergeEditorPreviewData({ ...(preview as any), components: currentResponseComponents }, currentTargetComponentIds);
  } catch (error: any) {
    const currentTargetComponentIds = editorRequestCoordinator.currentComponentIdsForRequest(requestToken, targetComponentIds);
    if (currentTargetComponentIds.length === 0) return;
    if (error?.name !== "AbortError") console.error("[DashboardEditor] Refresh preview data failed:", error);
    currentTargetComponentIds.forEach((componentId) => {
      const component = store.componentData.find((item: any) => item.id === componentId || item.componentCode === componentId);
      if (component) component.previewPending = false;
    });
  }
}

async function syncInitialRevision(request: EditorLoadRequest): Promise<boolean> {
  const response = await getDashboardRevisions(
    request.id,
    store.journalRevision || "0",
    store.revisionEtag,
    { suppressErrorMessage: true },
  );
  if (!canApplyEditorLoad(request)) return false;
  if (response.etag) {
    store.setRevisionEtag(response.etag);
    liveSync.setEtag(response.etag);
  }
  if (response.data) {
    store.setRevisionContext(response.data, response.etag);
    liveSync.setCurrentRevision(response.data);
  }
  return true;
}

async function loadEditorData(request: EditorLoadRequest): Promise<boolean> {
  const { id } = request;
  if (!id || !canApplyEditorLoad(request)) return false;
  store.editMode = "edit";
  store.dashboardId = id;
  const resourceLoadRequestConfig = { suppressErrorMessage: true } as const;
  const [detail, config] = await Promise.all([
    getDashboard(id, resourceLoadRequestConfig),
    getDashboardConfig(id, resourceLoadRequestConfig),
  ]);
  if (!canApplyEditorLoad(request)) return false;
  store.dashboardName = detail.dashboardName;
  publishStatus.value = detail.status || "draft";
  const rawComponents = (config.components || []) as any[];
  const components: EditorComponent[] = rawComponents.map((c: any) => {
    const componentId = String(c.id || c.componentCode);
    const previewSnapshot = store.getPreviewSnapshot(id, componentId);
    return {
      ...c,
      id: componentId,
      innerType: c.innerType || c.componentType,
      label: c.label || c.title,
      x: c.x ?? 2,
      y: c.y ?? 2,
      sizeX: c.sizeX ?? 36,
      sizeY: c.sizeY ?? 18,
      style: c.style || { width: 400, height: 300, rotate: 0, opacity: 1, borderRadius: 2, borderWidth: 1, borderStyle: "solid", borderColor: "#eef1f4", backgroundColor: "#ffffff", backgroundImage: null, boxShadow: "none", fontSize: 14, color: "#262626", fontWeight: "normal", textAlign: "left" },
      previewPending: !previewSnapshot,
      previewData: previewSnapshot,
    };
  });
  const canvasStyle = (config as any).canvasStyle || { width: 1920, height: 1080, scale: 1, backgroundColor: "#f0f2f5", backgroundImage: null, grid: 10 };
  store.loadConfig(components, canvasStyle, (config as any).pages, (config as any).currentPageId);
  if (!await syncInitialRevision(request)) return false;
  if (!canApplyEditorLoad(request)) return false;
  const initialComponentIds = currentEditorDataComponentIds();
  const initialPayload = {
    ...store.buildRuntimePayload(),
    ...(initialComponentIds.length ? { componentIds: initialComponentIds } : {}),
    refreshReason: "initialLoad",
  } as any;
  editorRequestCoordinator.nextVersion();
  const requestToken = editorRequestCoordinator.beginComponentRequest(initialComponentIds);
  const previewPromise = editorRequestCoordinator.runAbortable(
    `${id}:initial:${dashboardRuntimeFingerprint(initialPayload)}`,
    initialComponentIds,
    (signal) => previewDashboard(id, initialPayload, { ...resourceLoadRequestConfig, signal, suppressErrorMessage: true }),
  );
  void previewPromise.catch(() => undefined);
  void mergeInitialPreviewDataInBackground(request, requestToken, initialComponentIds, previewPromise);
  return true;
}

async function loadEditorPage() {
  const id = String(route.params.id || "");
  const request = createEditorLoadRequest(id);
  if (!id) {
    if (canApplyEditorLoad(request)) editorLoading.value = false;
    return;
  }
  editorLoading.value = true;
  editorLoadError.value = null;
  liveSync.stop();
  try {
    const applied = await loadEditorData(request);
    if (!applied || !canApplyEditorLoad(request)) return;
    editorLoading.value = false;
    await nextTick();
    if (!canApplyEditorLoad(request)) return;
    initializeEditorViewport();
    if (!canApplyEditorLoad(request)) return;
    liveSync.start();
  } catch (error: unknown) {
    if (!canApplyEditorLoad(request)) return;
    editorLoadError.value = error;
    if (apiErrorStatus(error) === 401) {
      return;
    }
    await attemptResourceStatusNavigation(error, (statusPath) =>
      router.replace({ path: statusPath, query: { returnTo: route.fullPath } }),
    );
  } finally {
    if (canApplyEditorLoad(request)) editorLoading.value = false;
  }
}

function retryEditorLoad() {
  void loadEditorPage();
}

function handleEditorLogin() {
  void router.replace({ path: "/login", query: { returnTo: route.fullPath } });
}

onMounted(() => {
  void loadEditorPage();
  void ensureAnalysisTablesLoaded();
});

watch(
  () => store.filterValues,
  (nextValues, previousValues) => {
    if (editorLoading.value || !store.dashboardId) return;
    const changedKeys = changedFilterValueKeys(nextValues || {}, previousValues || {});
    if (changedKeys.length === 0) return;
    const changedFilterIds = activeEditorLayoutComponents()
      .filter((component: any) => component.innerType === "filter")
      .filter((component: any) => changedKeys.includes(dashboardFilterValueKey(component)))
      .map((component: any) => String(component.id || component.componentCode || ""))
      .filter(Boolean);
    if (changedFilterIds.length > 0) scheduleFilterRefresh(changedFilterIds);
  },
  { deep: true },
);

watch(
  () => JSON.stringify({ selections: store.chartSelections, drills: store.drillStates }),
  (next, previous) => {
    if (editorLoading.value || !store.dashboardId) return;
    const nextState = JSON.parse(next || "{}") as { selections?: Record<string, unknown>; drills?: Record<string, unknown> };
    const previousState = JSON.parse(previous || "{}") as { selections?: Record<string, unknown>; drills?: Record<string, unknown> };
    const selectionChanges = changedRuntimeRecordKeys(nextState.selections || {}, previousState.selections || {})
      .map((componentId) => ({ kind: "selection" as const, componentId }));
    const drillChanges = changedRuntimeRecordKeys(nextState.drills || {}, previousState.drills || {})
      .map((componentId) => ({ kind: "drill" as const, componentId }));
    const changes = [...selectionChanges, ...drillChanges];
    if (changes.length > 0) scheduleEditorInteractionRefresh(changes);
  },
);

watch(
  () => route.params.id,
  (id, previousId) => {
    if (String(id || "") === String(previousId || "")) return;
    void loadEditorPage();
  },
);

onMounted(() => {
  window.addEventListener("resize", refreshViewport);
});

function initializeEditorViewport() {
  refreshViewport();
  canvasResizeObserver?.disconnect();
  if (typeof ResizeObserver !== "undefined" && canvasWorkbenchRef.value) {
    canvasResizeObserver = new ResizeObserver(refreshViewport);
    canvasResizeObserver.observe(canvasWorkbenchRef.value);
  }
}

onUnmounted(() => {
  editorLoadGeneration += 1;
  if (filterRefreshTimer) clearTimeout(filterRefreshTimer);
  filterRefreshTimer = null;
  pendingFilterComponentIds = new Set<string>();
  editorInteractionRefreshGeneration += 1;
  editorInteractionRefreshQueued = false;
  pendingEditorInteractionChanges = [];
  liveSync.stop();
  canvasResizeObserver?.disconnect();
  canvasResizeObserver = null;
  componentTransformStarts.clear();
  window.removeEventListener("resize", refreshViewport);
  store.resetEditor();
});
</script>

<style scoped>
.dashboard-editor {
  --editor-page-background: #f5f7fb;
  --editor-panel-background: #ffffff;
  --editor-control-background: #f8fafc;
  --editor-workbench-background: #eef3f8;
  --editor-border: #dbe5ef;
  --editor-inner-border: #e8eef5;
  --editor-row-background: #ffffff;
  --editor-row-hover-background: #f3f6fb;
  --editor-input-background: #ffffff;
  --editor-accent-soft: #eef4ff;
  --editor-accent: #2563eb;
  --editor-shadow-panel: 0 8px 24px rgba(15, 23, 42, 0.06);
  --editor-radius-panel: 8px;
  --editor-text-primary: #172033;
  --editor-text-secondary: #475569;
  --editor-text-muted: #7b8798;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--editor-page-background);
  color: var(--editor-text-primary);
}
.dashboard-editor:focus-visible { outline: 2px solid var(--product-focus-ring); outline-offset: -2px; }
.dashboard-editor :deep(.ant-input),
.dashboard-editor :deep(.ant-input-affix-wrapper),
.dashboard-editor :deep(.ant-picker),
.dashboard-editor :deep(.ant-input-number),
.dashboard-editor :deep(.ant-select:not(.ant-select-customize-input) .ant-select-selector) {
  border-color: var(--editor-inner-border) !important;
  background: var(--editor-input-background) !important;
  color: var(--editor-text-primary) !important;
  box-shadow: none !important;
}
.dashboard-editor :deep(.ant-btn-default),
.dashboard-editor :deep(.ant-btn-dashed) {
  border-color: var(--editor-inner-border) !important;
  background: var(--editor-control-background) !important;
  color: var(--editor-text-secondary) !important;
  box-shadow: none !important;
}
.dashboard-editor :deep(.ant-input::placeholder),
.dashboard-editor :deep(.ant-select-selection-placeholder) {
  color: var(--editor-text-muted) !important;
}

/* White dashboard editor workspace shell */
.dashboard-editor {
  isolation: isolate;
  background: var(--editor-page-background);
}

.editor-toolbar,
.analysis-source-panel,
.editor-canvas,
.editor-right {
  background-clip: padding-box;
}
/* End white dashboard editor workspace shell */

.editor-toolbar { display: grid; grid-template-columns: minmax(320px, 1fr) auto; grid-template-rows: 48px 38px; grid-template-areas: "primary actions" "tools tools"; align-items: center; height: 86px; padding: 0; background: var(--editor-panel-background); border-bottom: 1px solid var(--editor-border); box-shadow: 0 1px 0 rgba(15, 23, 42, 0.04); flex-shrink: 0; z-index: 10; }
.toolbar-left { grid-area: primary; display: flex; align-items: center; gap: 10px; min-width: 0; padding: 0 14px; }
.toolbar-center { justify-self: stretch; }
.editor-toolstrip { grid-area: tools; display: flex; align-items: center; justify-content: space-between; gap: 12px; min-width: 0; padding: 0 14px; border-top: 1px solid var(--editor-inner-border); background: var(--editor-control-background); }
.toolbar-right { grid-area: actions; justify-self: end; padding-right: 14px; }
.remote-config-alert { flex-shrink: 0; border-radius: 0; }
.title-input { max-width: 400px; font-size: 15px; font-weight: 600; }
.layout-mode-switch { display: inline-flex; align-items: center; gap: 6px; padding: 3px; border: 1px solid var(--editor-border); border-radius: 8px; background: #fff; }
.layout-mode-switch :deep(.ant-btn) { border-radius: 6px; }
.asset-actions { padding: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none; }
.editor-quick-actions { flex-shrink: 0; }
.asset-btn { width: 32px; height: 30px; border-radius: 3px; color: var(--editor-text-secondary); font-size: 16px; }
.asset-btn:hover { background: var(--editor-row-hover-background); color: var(--editor-accent); }
.toolbar-separator { display: inline-block; width: 1px; height: 20px; margin: 0 5px; background: var(--editor-border); }
.editor-body { display: grid; grid-template-columns: 260px minmax(0, 1fr) 320px; flex: 1; min-height: 0; overflow: hidden; }
.editor-left { background: var(--editor-panel-background); border-right: 1px solid var(--editor-border); display: flex; flex-direction: column; overflow: hidden; }
.analysis-source-panel { min-width: 0; background: var(--editor-panel-background); border-right: 1px solid var(--editor-border); box-shadow: none; display: flex; flex-direction: column; overflow: hidden; }
.analysis-source-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 12px 8px; }
.analysis-source-head strong { color: #172033; font-size: 14px; }
.analysis-source-head span { color: #64748b; font-size: 11px; white-space: nowrap; }
.analysis-table-search { width: calc(100% - 24px); margin: 0 12px 10px; }
.source-mode-tabs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; padding: 0 12px 10px; border-bottom: 1px solid var(--editor-border); }
.source-mode-tabs button { height: 30px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: #64748b; font: inherit; font-size: 12px; cursor: pointer; }
.source-mode-tabs button.active { border-color: rgba(37, 99, 235, 0.42); background: var(--editor-accent-soft); color: var(--editor-accent); font-weight: 700; }
.analysis-source-content { flex: 1; min-height: 0; overflow-y: auto; }
.analysis-source-section { padding: 12px; border-bottom: 1px solid var(--editor-border); }
.analysis-section-title { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.analysis-section-title strong { color: #334155; font-size: 12px; }
.analysis-table-list,
.analysis-chart-asset-list { display: grid; gap: 7px; }
.analysis-table-card,
.analysis-chart-asset-card { width: 100%; border: 1px solid var(--editor-border); border-radius: 8px; background: var(--editor-row-background); color: inherit; font: inherit; text-align: left; cursor: pointer; transition: border-color .16s ease, background .16s ease, transform .16s ease; }
.analysis-table-card { padding: 9px 10px; }
.analysis-table-card:hover,
.analysis-table-card.active,
.analysis-chart-asset-card:hover { border-color: rgba(37, 99, 235, 0.48); background: var(--editor-row-hover-background); }
.analysis-table-card strong,
.analysis-chart-asset-card strong { display: block; overflow: hidden; color: #172033; font-size: 12px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.analysis-table-card span,
.analysis-chart-asset-card span,
.analysis-chart-asset-card small { display: block; overflow: hidden; color: #64748b; font-size: 11px; line-height: 1.45; text-overflow: ellipsis; white-space: nowrap; }
.analysis-selected-table { margin: 0 0 8px; padding: 9px 10px; border: 1px solid rgba(37, 99, 235, 0.24); border-radius: 8px; background: var(--editor-accent-soft); }
.analysis-selected-table strong { display: block; color: var(--editor-accent); font-size: 12px; }
.analysis-selected-table span { display: block; margin-top: 2px; color: #64748b; font-size: 11px; }
.analysis-chart-asset-card { display: grid; grid-template-columns: 34px minmax(0, 1fr); align-items: center; gap: 8px; min-height: 58px; padding: 8px; }
.analysis-chart-asset-icon { display: inline-flex !important; align-items: center; justify-content: center; width: 30px; height: 28px; border-radius: 8px; background: var(--editor-accent-soft); color: var(--editor-accent) !important; font-size: 12px !important; font-weight: 800; }
.analysis-chart-asset-main { min-width: 0; }
.component-palette { padding: 12px; display: flex; flex-direction: column; gap: 8px; overflow-y: auto; }
.comp-item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border-radius: 6px; cursor: pointer; transition: background-color 0.2s, border-color 0.2s; border: 1px solid var(--editor-border); background: var(--editor-row-background); color: inherit; font: inherit; text-align: left; }
.comp-item:hover { background: var(--editor-row-hover-background); border-color: var(--editor-accent); }
.comp-icon { font-size: 18px; color: var(--product-color-primary); }
.comp-item-import { margin-top: 4px; border-style: dashed; border-color: var(--product-color-primary); }
.comp-icon-import,
.comp-item-import-label { color: var(--product-color-primary); }
.comp-item span { font-size: 13px; }
.layer-list { padding: 8px; display: flex; flex-direction: column; gap: 2px; overflow-y: auto; }
.layer-item { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 4px; cursor: pointer; font-size: 13px; }
.layer-item:hover { background: var(--editor-row-hover-background); }
.layer-item.active { background: var(--editor-accent-soft); }
.layer-select { display: flex; flex: 1; min-width: 0; align-items: center; gap: 8px; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.layer-icon { font-size: 14px; color: #8c8c8c; }
.layer-delete { display: inline-flex; margin-left: auto; padding: 4px; border: 0; background: transparent; color: #bfbfbf; font-size: 12px; cursor: pointer; }
.layer-delete:hover { color: #ff4d4f; }
.editor-canvas { min-width: 0; overflow: hidden; display: flex; flex-direction: column; background: var(--editor-workbench-background); }
.canvas-workbench { position: relative; flex: 1; min-height: 0; overflow: hidden; background: var(--editor-workbench-background); border-top: 1px solid var(--editor-border); }
.canvas-workbench::before { content: ""; position: absolute; inset: 0; pointer-events: none; background-image: linear-gradient(rgba(148,163,184,0.11) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.11) 1px, transparent 1px); background-size: 16px 16px; opacity: 0.55; }
.canvas-scroll { position: relative; z-index: 1; width: 100%; height: 100%; overflow: auto; display: grid; place-items: center; padding: 28px 42px 24px 50px; box-sizing: border-box; }
.canvas-stage { flex-shrink: 0; position: relative; }
.canvas-ruler { position: absolute; z-index: 3; pointer-events: none; color: #64748b; font-size: 10px; line-height: 1; background: rgba(248,250,252,0.92); }
.canvas-ruler-top { left: 0; top: -24px; width: 100%; height: 24px; border-bottom: 1px solid rgba(100,116,139,0.28); }
.canvas-ruler-left { left: -38px; top: 0; width: 38px; height: 100%; border-right: 1px solid rgba(100,116,139,0.28); }
.canvas-ruler span { position: absolute; display: block; }
.canvas-ruler-top span { bottom: 5px; transform: translateX(-1px); }
.canvas-ruler-left span { right: 7px; transform: translateY(-50%); }
.canvas-scaler { flex-shrink: 0; }
.canvas-grid { border: 1px solid #d8e0ea; border-radius: 2px; box-shadow: 0 18px 46px rgba(15,23,42,0.12), 0 1px 2px rgba(15,23,42,0.08); position: relative; background-image: linear-gradient(rgba(100,116,139,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(100,116,139,0.035) 1px, transparent 1px); background-size: 20px 20px; }
.canvas-grid :deep(.editor-component) { z-index: 3; }
.canvas-guide-line { position: absolute; z-index: 4; pointer-events: none; border-color: rgba(22,119,255,0.72); }
.canvas-guide-line-x { left: 0; right: 0; height: 0; border-top: 1px dashed rgba(22,119,255,0.72); }
.canvas-guide-line-y { top: 0; bottom: 0; width: 0; border-left: 1px dashed rgba(22,119,255,0.72); }
.canvas-empty { position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #bfbfbf; }
.empty-icon { font-size: 64px; }
.canvas-empty p { margin-top: 16px; font-size: 14px; }
.canvas-footer { height: 54px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 14px 0 18px; background: var(--editor-panel-background); border-top: 1px solid var(--editor-border); }
.page-strip { display: flex; align-items: center; gap: 8px; min-width: 0; overflow-x: auto; }
.page-strip :deep(.ant-btn-primary) { background: var(--editor-accent); border-color: var(--editor-accent); }
.canvas-footer :deep(.ant-btn-dangerous) { color: var(--product-color-danger); border-color: var(--product-color-danger); }
.page-tab-wrap { display: inline-flex; flex-shrink: 0; align-items: center; gap: 2px; }
.page-tab-btn { display: inline-flex; align-items: center; gap: 6px; max-width: 180px; }
.page-tab-name { display: inline-block; min-width: 0; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.page-edit-button { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 3px; background: transparent; color: #64748b; cursor: pointer; }
.page-edit-button:hover { background: var(--editor-row-hover-background); color: var(--editor-accent); }
.page-rename-input { width: 132px; }
.canvas-meta { display: flex; align-items: center; gap: 16px; color: #475569; font-size: 13px; white-space: nowrap; }
.canvas-zoom-control { display: inline-flex; align-items: center; gap: 6px; padding-left: 12px; border-left: 1px solid var(--editor-border); }
.canvas-zoom-select { width: 116px; }
.canvas-zoom-percent { width: 58px; }
.canvas-zoom-percent-suffix { margin-left: -3px; color: #64748b; font-size: 12px; }
.canvas-zoom-control :deep(.ant-btn) { min-width: 28px; padding: 0 7px; }
.editor-right { background: var(--editor-panel-background); border-left: 1px solid var(--editor-border); box-shadow: none; display: flex; flex-direction: column; overflow: hidden; }
.prop-header { padding: 12px 14px 8px; display: flex; flex-direction: column; gap: 2px; flex-shrink: 0; }
.prop-title { font-size: 14px; font-weight: 600; }
.prop-type { font-size: 12px; color: #8c8c8c; }
.prop-tabs { display: grid; grid-template-columns: repeat(4, 1fr); height: 34px; padding: 0 8px; border-bottom: 1px solid var(--editor-border); flex-shrink: 0; }
.prop-tab { position: relative; border: 0; background: transparent; color: #64748b; font-size: 12px; cursor: pointer; }
.prop-tab:hover { color: var(--editor-accent); }
.prop-tab.active { color: var(--editor-accent); font-weight: 600; }
.prop-tab.active::after { content: ""; position: absolute; right: 8px; bottom: -1px; left: 8px; height: 2px; background: var(--editor-accent); }
.prop-body { flex: 1; overflow-y: auto; padding: 0; }
.prop-empty { display: flex; align-items: center; justify-content: center; flex: 1; }
.page-move-panel { padding: 12px 16px; border-bottom: 1px solid var(--editor-inner-border); background: var(--editor-control-background); }
.page-move-label { display: block; margin-bottom: 6px; color: #64748b; font-size: 12px; }
.animation-empty { margin: 18px 14px; padding: 18px 12px; border: 1px dashed #d8dee8; color: #94a3b8; font-size: 12px; text-align: center; }
.asset-menu { width: 260px; max-height: 440px; display: flex; flex-direction: column; gap: 8px; }
.asset-menu-wide { width: 360px; }
.asset-menu-head { display: flex; align-items: center; justify-content: space-between; color: #1f2937; padding-bottom: 4px; border-bottom: 1px solid var(--editor-border); }
.asset-list { display: flex; flex-direction: column; gap: 6px; max-height: 340px; overflow-y: auto; padding-top: 4px; }
.asset-source-title { color: #64748b; font-size: 12px; margin: 2px 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.asset-row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 42px; padding: 8px 10px; border-radius: 8px; cursor: pointer; border: 1px solid var(--editor-border); background: var(--editor-row-background); color: inherit; font: inherit; text-align: left; transition: background-color 0.15s ease, border-color 0.15s ease; }
.asset-row:hover,
.asset-row.active { background: var(--editor-row-hover-background); border-color: var(--editor-accent); }
.asset-row-select { display: flex; flex: 1; min-width: 0; align-items: center; gap: 10px; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.asset-row-icon { width: 34px; height: 28px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; background: #eef2ff; color: #334155; font-size: 12px; flex-shrink: 0; }
.asset-row-icon.chart { width: 58px; color: var(--editor-accent); background: var(--editor-accent-soft); }
.asset-row-vicon { color: var(--editor-accent); font-size: 18px; flex-shrink: 0; }
.asset-row-main { display: flex; flex-direction: column; min-width: 0; }
.asset-row-title { color: #1f2937; font-size: 13px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.asset-row-sub { color: #94a3b8; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.asset-delete { display: inline-flex; margin-left: auto; padding: 5px; border: 0; background: transparent; color: #94a3b8; cursor: pointer; }
.asset-delete:hover { color: #ff4d4f; }
.import-chart-actions { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; color: #64748b; font-size: 12px; }
.import-chart-option { display: flex; align-items: center; padding: 8px 12px; margin-bottom: 6px; border: 1px solid var(--editor-border); border-radius: 6px; background: var(--editor-row-background); transition: background-color 0.16s ease, border-color 0.16s ease; }
.import-chart-option:hover { border-color: var(--editor-accent); background: var(--editor-row-hover-background); }
.import-chart-checkbox { margin-right: 10px; }
.import-chart-type-tag { margin-right: 8px; border-color: var(--editor-border); background: var(--editor-row-background); color: var(--product-text-secondary); }
.import-chart-type-tag--primary { border-color: var(--editor-accent); background: var(--editor-accent-soft); color: var(--editor-accent); }
.import-chart-type-tag--success { border-color: var(--product-color-positive); background: var(--product-color-positive-soft); color: var(--product-text-positive); }
.import-chart-type-tag--warning { border-color: var(--product-color-warning); background: var(--product-color-warning-soft); color: var(--product-color-warning); }
:global(.dashboard-asset-popover .ant-popover-inner-content) { padding: 12px; }
.beautify-modal { display: flex; flex-direction: column; gap: 16px; }
.beautify-intro { margin: 0; color: #64748b; font-size: 13px; line-height: 22px; }
.beautify-preset-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.beautify-preset-card {
  position: relative;
  display: grid;
  grid-template-rows: auto 92px auto auto auto;
  gap: 8px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--editor-border);
  border-radius: var(--editor-radius-panel);
  background: var(--editor-panel-background);
  box-shadow: var(--editor-shadow-panel);
  cursor: pointer;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}
.beautify-preset-card:hover,
.beautify-preset-card.active { border-color: var(--product-color-primary); box-shadow: var(--product-shadow-floating); transform: translateY(-1px); }
.beautify-preset-card > strong { color: #172033; font-size: 14px; }
.beautify-preset-card > span:not(.beautify-preset-preview) { color: #5b667a; font-size: 12px; line-height: 18px; }
.beautify-preset-card > small { color: #8a94a6; font-size: 11px; line-height: 17px; }
.beautify-preset-preview { position: relative; overflow: hidden; border-radius: 8px; border: 1px solid rgba(255,255,255,0.38); }
.beautify-preset-preview::before { content: ""; position: absolute; inset: 10px; border-radius: 8px; background: rgba(255,255,255,0.72); box-shadow: 0 12px 24px rgba(15,23,42,0.1); }
.beautify-preset-preview i { position: absolute; z-index: 1; display: block; border-radius: 999px; }
.beautify-preset-preview i:nth-child(1) { left: 18px; top: 22px; width: 46px; height: 8px; }
.beautify-preset-preview i:nth-child(2) { left: 18px; bottom: 22px; width: 86px; height: 8px; }
.beautify-preset-preview i:nth-child(3) { right: 18px; bottom: 22px; width: 34px; height: 34px; }
.beautify-preset-card--clear-operations .beautify-preset-preview { background: linear-gradient(135deg, #f2f6fd, #dff8f2); }
.beautify-preset-card--clear-operations .beautify-preset-preview i { background: #516cb6; }
.beautify-preset-card--vibrant-commerce .beautify-preset-preview { background: radial-gradient(circle at 70% 20%, rgba(255,177,74,.36), transparent 34%), linear-gradient(135deg, #1a1018, #3a182e); }
.beautify-preset-card--vibrant-commerce .beautify-preset-preview::before { background: rgba(42, 18, 38, 0.74); border: 1px solid rgba(255,177,74,.18); }
.beautify-preset-card--vibrant-commerce .beautify-preset-preview i { background: #35d0c3; }
.beautify-preset-card--business-management .beautify-preset-preview { background: linear-gradient(135deg, #f4f6fa, #e8edf6); }
.beautify-preset-card--business-management .beautify-preset-preview i { background: #2457d6; }
.beautify-protection-list { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; padding: 12px; border-radius: 8px; background: var(--editor-control-background); border: 1px solid var(--editor-border); }

@media (max-width: 1280px) {
  .editor-body { grid-template-columns: 240px minmax(0, 1fr) 280px; }
  .editor-toolbar { grid-template-columns: minmax(240px, 1fr) auto; }
}
</style>
