import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const dashboardEditorSource = await readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8');
const editorComponentSource = await readFile('apps/admin/src/editor-components/canvas/EditorComponent.vue', 'utf8');
const filterAttrSource = await readFile('apps/admin/src/editor-components/filter/Attr.vue', 'utf8');
const filterLinkageSource = await readFile('apps/shared/dashboardFilterLinkage.ts', 'utf8');
const chartComponentSource = await readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8');
const runtimeChartRendererSource = await readFile('apps/shared/components/RuntimeChartRenderer.vue', 'utf8');
const chartConfigSource = await readFile('apps/shared/chartConfig.ts', 'utf8');
const metricCardComponentSource = await readFile('apps/admin/src/editor-components/metricCard/Component.vue', 'utf8');
const metricCardAttrSource = await readFile('apps/admin/src/editor-components/metricCard/Attr.vue', 'utf8');
const chartAttrSource = await readFile('apps/admin/src/editor-components/chart/Attr.vue', 'utf8');
const analysisEditorSource = await readFile('apps/admin/src/views/analysis/AnalysisTableEditorView.vue', 'utf8');
const linkagePanelSource = await readFile('apps/admin/src/views/dashboard-center/DashboardLinkagePanel.vue', 'utf8');
const dashboardPreviewSource = await readFile('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue', 'utf8');
const dashboardStoreSource = await readFile('apps/admin/src/stores/dashboardEditor.ts', 'utf8');
const dashboardLiveSyncSource = await readFile('apps/admin/src/composables/useDashboardLiveSync.ts', 'utf8');
const fieldMappingModalSource = await readFile('apps/admin/src/views/dashboard-center/DashboardFieldMappingModal.vue', 'utf8');
const datasetEngineSource = await readFile('apps/admin/src/stores/datasetEngine.ts', 'utf8');
const dashboardTypesSource = await readFile('apps/admin/src/types/dashboard-center.ts', 'utf8');
const groupComponentSource = await readFile('apps/admin/src/editor-components/group/Component.vue', 'utf8');
const textComponentSource = await readFile('apps/admin/src/editor-components/text/Component.vue', 'utf8');
const filterComponentSource = await readFile('apps/admin/src/editor-components/filter/Component.vue', 'utf8');
const dashboardServiceSource = await readFile('apps/backend/src/modules/dashboard/dashboard.service.ts', 'utf8');
const publishBundleServiceSource = await readFile('apps/backend/src/modules/publish/dashboard-publish-bundle.service.ts', 'utf8');
const portalServiceSource = await readFile('apps/backend/src/modules/portal/portal.service.ts', 'utf8');
const portalDashboardSource = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');

function sourceBlock(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `缺少 ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  return source.slice(start, end >= 0 ? end : source.length);
}

const loadEditorDataBlock = sourceBlock(
  dashboardEditorSource,
  'async function loadEditorData',
  'async function loadEditorPage',
);
const mergeInitialEditorPreviewBlock = sourceBlock(
  dashboardEditorSource,
  'async function mergeInitialPreviewDataInBackground',
  'function currentEditorDataComponentIds',
);

assert.match(dashboardEditorSource, /class="canvas-ruler canvas-ruler-top"/, '看板编辑器应渲染顶部刻度尺');
assert.match(dashboardEditorSource, /class="canvas-ruler canvas-ruler-left"/, '看板编辑器应渲染左侧刻度尺');
assert.match(dashboardEditorSource, /dragGuideStyle|canvas-guide-line/, '看板编辑器应渲染拖拽辅助线');
assert.match(dashboardEditorSource, /:scale="canvasScale"/, '组件拖拽必须接收当前画布缩放比例');
assert.match(dashboardEditorSource, /canvasGridRef/, '画布投放坐标应基于实际画布元素，而不是外层容器');
assert.match(dashboardEditorSource, /selectAllImportCharts|allChartsSelected/, '导入分析表图表应支持一键全选');
assert.match(dashboardEditorSource, /addAllAnalysisCharts/, '顶部分析图表面板应支持一键添加全部图表');
assert.match(dashboardEditorSource, /staggerImportedComponent/, '批量导入图表应自动错位排布');
assert.match(dashboardEditorSource, /gaugeDisplayMode|gaugePercentLabel/, '引用分析图表时应同步仪表显示配置');
assert.match(dashboardEditorSource, /DashboardLinkagePanel/, '看板编辑器应接入联动管理面板');
assert.match(dashboardEditorSource, /showLinkageDrawer/, '看板编辑器应提供联动管理抽屉入口');
assert.match(dashboardEditorSource, /locateLinkageComponent/, '联动管理面板应支持定位来源或目标组件');
assert.match(
  dashboardEditorSource,
  /availableBeautifyPresets[\s\S]*resolveDashboardThemeRuntime[\s\S]*preset\.themeId/,
  '一键美化必须按当前布局过滤不兼容主题',
);
assert.match(
  dashboardEditorSource,
  /v-for="preset in availableBeautifyPresets"/,
  '美化弹窗只能渲染当前布局兼容的预设',
);
assert.match(dashboardEditorSource, /class="canvas-workbench"/, '画布区应使用类似九数云的中央工作台容器');
assert.match(dashboardEditorSource, /fitCanvasScale/, '画布缩放应基于实际视口计算适配比例');
assert.match(dashboardEditorSource, /manualCanvasZoom/, '画布底部应提供手动缩放控制，而不是只显示文本');
assert.match(dashboardEditorSource, /zoomOptions/, '画布底部应提供常用缩放档位');
assert.match(dashboardEditorSource, /customCanvasZoomPercent/, '画布底部应支持自定义百分比输入');
assert.match(dashboardEditorSource, /handleCustomCanvasZoomCommit/, '自定义百分比应有明确提交入口，避免输入中途频繁抖动画布');
assert.match(dashboardEditorSource, /class="canvas-zoom-control"/, '画布底部应渲染可操作的缩放控件');
assert.doesNotMatch(dashboardEditorSource, /viewportHeight\.value - 96/, '适应画布不应过度扣减高度，避免上下可用空间浪费');
assert.match(dashboardEditorSource, /\.canvas-scroll[\s\S]*place-items:\s*center/, '画布缩放后应在工作台中居中适配，减少无意义上下滚动');
assert.doesNotMatch(dashboardEditorSource, /\.canvas-scroll[\s\S]*align-items:\s*flex-start/, '画布不应固定从顶部对齐导致缩放后仍需上下拉动');

assert.match(editorComponentSource, /scale:\s*number/, '画布组件应声明 scale prop');
assert.match(editorComponentSource, /props\.scale\s*\|\|\s*1/, '拖拽计算应读取 scale prop');
assert.match(editorComponentSource, /dx\s*\/\s*scale|dy\s*\/\s*scale/, '拖拽位移应除以画布缩放比例');
assert.match(editorComponentSource, /updateGuide/, '组件拖拽应向父级发出辅助线状态');
assert.match(editorComponentSource, /data-component-id/, '画布组件应暴露稳定组件 ID 供真实页面视觉 QA 采集');
assert.match(editorComponentSource, /themeRuntime:\s*DashboardThemeRuntime/, '画布组件外壳应接收页面级主题运行时');
assert.match(editorComponentSource, /deriveDashboardComponentThemeRuntime/, '画布组件外壳应从页面主题纯派生组件覆盖，而不是重新解析 token');
assert.doesNotMatch(editorComponentSource, /resolveDashboardRenderTokens/, '画布组件外壳不应逐组件重新解析主题 token');
assert.doesNotMatch(editorComponentSource, /SOFT_CARD_SHADOW|polishedShadow|polishedBorderColor/, '画布组件不应保留旧投影/边框 fallback');
assert.match(editorComponentSource, /border:\s*1px solid #13a8a8/, '画布组件选中态应使用 1px 青色轮廓');
assert.match(
  editorComponentSource,
  /\.transform-interaction-overlay[\s\S]*position:\s*fixed[\s\S]*pointer-events:\s*none/,
  '选中控制层应脱离缩放画布，并且不能遮挡组件内容',
);
assert.match(
  editorComponentSource,
  /\.resize-handle[\s\S]*pointer-events:\s*auto/,
  '固定屏幕尺寸的八向控制点应保持独立命中能力',
);

assert.match(filterAttrSource, /singleLinkedChart/, '筛选器参考字段应按单个联动图表收敛');
assert.match(filterAttrSource, /referenceFieldDisabled/, '多个图表联动时应禁用混合参考字段下拉');
assert.doesNotMatch(filterAttrSource, /filterFields\.value\s*=\s*\[\.\.\.union\.values\(\)\]/, '筛选器不应再把多个图表字段并集作为参考字段');
assert.match(filterAttrSource, /clearMissingMappings/, '筛选器属性应支持一键清理失效联动目标');
assert.match(filterAttrSource, /目标组件不存在或不在当前页/, '筛选器属性应提示失效目标原因');
assert.match(filterAttrSource, /筛选器配置流程/, '筛选器属性应用业务流程提示说明配置顺序');
assert.match(filterAttrSource, /showFieldBindingModal/, '筛选器属性应通过绑定字段入口打开配置弹窗');
assert.match(filterAttrSource, /addBindingField/, '筛选器绑定字段弹窗应提供添加字段流程');
assert.match(filterAttrSource, /selectedBindingChartId/, '筛选器绑定字段流程应先选择目标图表');
assert.match(filterAttrSource, /binding-field-layout/, '筛选器绑定字段弹窗应使用图表和字段分区布局');
assert.match(filterAttrSource, /sourceFieldOptionsForChart/, '筛选器绑定字段应展示来源表全字段，而不是只展示图表引用字段');
assert.match(filterAttrSource, /resolveChartSourceScope/, '筛选器绑定字段应复用共享图表来源解析');
assert.match(filterAttrSource, /filterFieldsForChartSource/, '筛选器绑定字段候选不应跨来源表混用字段');
assert.match(filterAttrSource, /chartSourceContexts[\s\S]*flowConfig/, '筛选器来源解析应传入分析流 flowConfig，避免同名字段误判来源表');
assert.match(filterAttrSource, /resolveDashboardChartSourceKey/, '筛选器同来源表自动绑定应使用共享来源键');
assert.match(filterAttrSource, /selectedBindingFieldGroups|binding-field-group-title/, '多来源图表字段应按来源表分组展示');
assert.match(filterLinkageSource, /export function resolveChartSourceScope/, '共享联动模块应导出图表来源 scope 解析');
assert.match(filterLinkageSource, /export function filterFieldsForChartSource/, '共享联动模块应导出按图表来源过滤字段的函数');
assert.match(filterLinkageSource, /resolveFlowSourceTableName/, '共享来源解析应支持按分析流 inputNodeId 追踪真实来源表');
assert.match(filterLinkageSource, /kind: 'multiple'|kind:\s*'multiple'/, '共享来源解析应识别多来源图表');
assert.match(filterLinkageSource, /sourceFields\.filter\(\(field\) => allowed\.has/, '多来源候选字段只能来自实际涉及的来源表');
assert.match(filterAttrSource, /binding-chart-search/, '筛选器绑定字段弹窗应提供紧凑图表搜索列表');
assert.match(filterAttrSource, /sameSourceLinkedCharts/, '筛选器绑定字段应支持同来源表图表自动联动');
assert.doesNotMatch(filterAttrSource, /const sourceFields = scopedFields\.length > 0 \? scopedFields : fields/, '筛选器绑定字段不应把来源字段收窄为图表字段');
assert.doesNotMatch(filterAttrSource, /class="mapping-panel"/, '筛选器属性右侧不应直接铺开旧字段映射面板');

assert.match(chartComponentSource, /migrateLegacyChartConfigToSpec/, '看板图表应先把旧配置迁移为唯一 ChartSpec');
assert.match(chartComponentSource, /buildChartQueryPlan/, '看板图表请求应由 ChartSpec 生成唯一 QueryPlan');
assert.match(chartComponentSource, /RuntimeChartRenderer/, '看板图表外壳应交给共享运行时渲染器渲染');
assert.match(runtimeChartRendererSource, /buildRuntimeChartOption/, '共享运行时渲染器内部应统一使用 Chart Runtime 2.0 构建器');
assert.match(chartComponentSource, /requestGeneration/, '看板图表请求应使用 generation 防止旧响应覆盖新结果');
assert.match(chartConfigSource, /buildResponsiveGaugeOption/, '共享 Dashboard 图表构建器内部应复用自适应仪表构建器');
assert.doesNotMatch(chartComponentSource, /ResizeObserver/, '看板图表适配层不得重复观察共享 renderer 的 plot');
assert.match(runtimeChartRendererSource, /new ResizeObserver/, '共享 renderer 必须根据真实图表容器大小自适应');
assert.doesNotMatch(chartComponentSource, /linkage-condition/, '图表上不应显示点击联动条件浮层标注');
assert.match(
  runtimeChartRendererSource,
  /chartPlotContainer[\s\S]*width:\s*observedPlotSize\.value\?\.width[\s\S]*height:\s*observedPlotSize\.value\?\.height/,
  'Runtime 2.0 图表必须消费共享 renderer 测得的真实 plot 尺寸',
);
assert.match(
  chartComponentSource,
  /dashboardOverridesThemeRole[\s\S]*dashboardOverrides\.themeRole[\s\S]*dashboardVisualOverrides\.themeRole/,
  '图表运行时应让 dashboardOverrides.themeRole 优先于快照和迁移默认值',
);
assert.match(
  chartComponentSource,
  /themeRole:\s*dashboardOverridesThemeRole\.value/,
  'ChartSpec.visual.themeRole 必须显式采用看板侧主题角色覆盖',
);
for (const [name, source] of [
  ['chart', chartComponentSource],
  ['metricCard', metricCardComponentSource],
  ['filter', filterComponentSource],
  ['text', textComponentSource],
  ['group', groupComponentSource],
]) {
  assert.match(source, /themeRuntime:\s*DashboardThemeRuntime/, `${name} 组件必须接收画布派生的主题运行时`);
  assert.doesNotMatch(source, /resolveDashboardThemeRuntime|resolveDashboardRenderTokens/, `${name} 组件不得自行解析画布主题`);
}
assert.doesNotMatch(
  chartComponentSource,
  /visual:\s*\{\s*\.\.\.existing\.visual,\s*\.\.\.migrated\.visual\s*\}/,
  '图表快照视觉不应被迁移默认值反向覆盖',
);
assert.match(
  chartComponentSource,
  /runtimeQueryPlan[\s\S]*queryPlanSnapshot[\s\S]*mergeRuntimeQueryPlan/,
  '图表运行查询应优先消费 queryPlanSnapshot，再叠加运行态筛选排序',
);
assert.match(chartConfigSource, /dashboardTight/, '常用看板尺寸图表应在共享构建器启用紧凑布局，而不只处理极小图表');
assert.match(chartConfigSource, /radius:[\s\S]*dashboardTight/, '常用尺寸饼图应在共享构建器按紧凑尺寸调整半径和中心');
assert.match(chartComponentSource, /getRuntimeFiltersForChart/, '图表请求应统一读取筛选器和点击联动过滤条件');
assert.match(chartComponentSource, /buildInteractionPayload\(\)\.interactionFilters/, '编辑器图表请求必须合并点击联动产生的目标过滤条件');
assert.match(chartComponentSource, /chart-component-filtered/, '被点击联动影响的目标图表应有可见状态反馈');
assert.match(metricCardComponentSource, /metric-card-adapter--filtered/, '被点击联动影响的目标指标卡也应有可见状态反馈');
assert.match(metricCardComponentSource, /getInteractionFiltersForChart/, '指标卡过滤状态应只反映点击联动条件');
assert.match(chartAttrSource, /gaugeDisplayMode/, '看板图表属性应可配置仪表显示模式');
assert.match(chartAttrSource, /clickLinkageWarning/, '图表属性应提示点击联动配置问题');
assert.match(chartAttrSource, /fieldOptionsForLinkageTarget/, '点击联动目标字段应按目标图来源表字段提供候选项');
assert.doesNotMatch(chartAttrSource, /target\.targetField[\s\S]{0,260}v-for="f in filteredFields"/, '点击联动目标字段不应复用来源图字段候选项');
assert.match(chartAttrSource, /loadLinkageTargetFields/, '跨分析表或数据集的联动目标应独立加载字段元数据');
assert.match(chartAttrSource, /linkageTargetFieldCache/, '跨源目标字段应缓存到目标组件维度');
assert.match(chartAttrSource, /if \(syncAvailableFilterFieldsForLinkageTargets\(\)\) store\.recordSnapshot\(\)/, '跨源目标字段异步加载完成后应重新同步隐藏过滤字段');
assert.doesNotMatch(chartAttrSource, /const candidates = scopedFields\.length > 0 \? scopedFields : sourceFields/, '目标来源解析为空时不得回退来源图字段');
assert.match(chartAttrSource, /availableFilterFields/, '点击联动目标图应记录可过滤字段，避免隐藏字段被联动图谱误报不存在');
assert.match(chartAttrSource, /一键启用同源图表联动/, '图表属性应提供一键启用同源联动入口');
assert.match(chartAttrSource, /buildAutomaticClickLinkagePlan/, '同源联动目标发现应复用共享物理来源解析');
assert.match(chartAttrSource, /automaticLinkagePreview/, '图表属性应预览自动联动与跳过关系');
assert.match(chartAttrSource, /invalidDrillLevels/, '图表属性应提示无效下钻层级');
assert.match(chartAttrSource, /图表联动配置流程/, '图表联动属性应用流程提示说明配置顺序');
assert.match(chartAttrSource, /每个目标图用哪个字段接收点击值/, '图表联动属性应解释目标字段的接收含义');
assert.match(analysisEditorSource, /gaugeDisplayMode/, '分析表仪表配置应可配置显示模式');
assert.match(analysisEditorSource, /gaugePercentLabel/, '分析表仪表配置应可配置百分比标签');

assert.match(linkagePanelSource, /buildDashboardLinkageGraph/, '联动管理面板应使用共享联动图谱');
assert.match(linkagePanelSource, /暂无联动关系/, '联动管理面板应提供空状态');
assert.match(linkagePanelSource, /record\.reason/, '联动管理面板应展示失效原因');
assert.match(linkagePanelSource, /graph\.summary\.skipped/, '联动管理面板应汇总跨源跳过关系');
assert.match(linkagePanelSource, /record\.origin/, '联动管理面板应区分自动与手工关系');
assert.match(dashboardPreviewSource, /activeInteractionSources/, '看板预览应展示当前生效联动来源');
assert.match(dashboardPreviewSource, /clearInteractionSource/, '看板预览应支持按来源清除联动');
assert.match(dashboardPreviewSource, /buildRuntimeFilterPayload|runtimeFilterPayloadFor/, '预览请求应复用运行时过滤载荷构造，避免筛选器和点击联动分叉');
assert.match(dashboardPreviewSource, /const previewPromise = requestCoordinator\.runAbortable[\s\S]*previewDashboard\(id,\s*initialPayload,\s*\{\s*signal\s*\}\)/, '管理预览应独立启动带 initialLoad 载荷且可取消的 preview 请求，先渲染配置骨架');
assert.match(dashboardPreviewSource, /void previewPromise\.catch\(\(\) => undefined\)/, '管理预览 previewPromise 启动后必须立即挂降级 catch，避免 revision 失败时产生未处理 Promise');
assert.match(
  dashboardPreviewSource,
  /const normalizedComponents = normalizeComponents\([\s\S]*materializeDashboardLayoutVariant\([\s\S]*components\.value = layoutVariant\.components[\s\S]*const requestToken = requestCoordinator\.beginComponentRequest\(initialComponentIds\)[\s\S]*mergeInitialPreviewDataInBackground\(requestToken,\s*initialComponentIds,\s*previewPromise\)/,
  '管理预览应先创建组件树并实体化当前布局，再用组件级后台 helper 异步合并整板数据',
);
assert.doesNotMatch(
  dashboardPreviewSource,
  /component\.pageId\s*=\s*currentPageId\.value/,
  '管理预览不能在运行态批量改写可见组件 pageId，否则会污染分页并掩盖缺图',
);
assert.match(dashboardPreviewSource, /async function mergeInitialPreviewDataInBackground[\s\S]*currentComponentIdsForRequest\(requestToken,\s*initialComponentIds\)[\s\S]*requestCoordinator\.currentComponentsFromResponse\(requestToken,\s*previewComponents,\s*initialComponentIds\)[\s\S]*mergePreviewComponents\(currentResponseComponents,\s*currentInitialComponentIds\)[\s\S]*catch[\s\S]*currentComponentIdsForRequest\(requestToken,\s*initialComponentIds\)[\s\S]*mergePreviewComponents\(\[\],\s*currentInitialComponentIds\)/, '管理预览后台合并成功和失败路径都必须只清理仍属于当前请求的组件 pending');
assert.match(dashboardPreviewSource, /function mergePreviewComponents\(previewComponents:[\s\S]*componentIds\?:\s*string\[\][\s\S]*if \(scope\.size > 0 && !scope\.has\(componentId\)[\s\S]*previewPending: false/, '管理预览局部合并不得清理 scope 外组件的 pending 状态');
assert.match(dashboardPreviewSource, /onUnmounted\([\s\S]*requestCoordinator\.nextVersion\(\)/, '管理预览卸载时必须失效在途请求，避免离开页面后慢响应继续写入');
assert.match(dashboardPreviewSource, /refreshingComponentIds/, '管理预览联动时应立即标记受影响组件');
assert.match(dashboardPreviewSource, /MIN_REFRESH_FEEDBACK_MS\s*=\s*180/, '管理预览刷新提示应至少保留 180ms，避免缓存命中时一闪而过');
assert.doesNotMatch(dashboardPreviewSource, /setTimeout\(\(\) => refreshPreviewData\(\[\.\.\.selectionChanges, \.\.\.drillChanges\]\),\s*120\)/, '点击联动不应再人为等待 120ms');
assert.match(dashboardPreviewSource, /scheduleInteractionRefresh\(\[\.\.\.selectionChanges,\s*\.\.\.drillChanges\]\)/, '点击联动应进入 50ms 批处理后触发局部查询，避免请求风暴');
assert.match(dashboardPreviewSource, /preview-body-ref|previewBodyRef/, '预览缩放应基于真实预览容器尺寸');
assert.match(dashboardPreviewSource, /resolveDashboardLayoutMode/, '管理端预览应读取保存的 PC 布局模式');
assert.match(dashboardPreviewSource, /previewLayoutMode/, '管理端预览应计算 commandScreen 和 business 布局分流');
assert.match(dashboardPreviewSource, /:layout-mode="previewCanvasRenderMode"/, '管理端预览应把布局模式传给画布渲染器');
assert.doesNotMatch(dashboardPreviewSource, /layout-mode="adaptive"/, '管理端预览不能固定走 adaptive，避免大屏布局不生效');
assert.match(dashboardPreviewSource, /preview-spin > :deep\(\.ant-spin-nested-loading\)/, '管理预览应把 Ant Spin 的真实中间容器撑满可用高度');
assert.doesNotMatch(dashboardPreviewSource, /viewportWidth\.value - 360/, '预览宽度不能再硬编码扣除不存在的编辑器侧栏');
assert.match(dashboardStoreSource, /buildDashboardRuntimePayload/, '编辑器 Store 应委托共享 DashboardRuntime 生成筛选与联动载荷');
assert.match(dashboardStoreSource, /createDashboardComponentIndex/, '编辑器 Store 应使用共享组件别名索引读取过滤条件');
assert.match(dashboardStoreSource, /runtimeFiltersForComponent/, '编辑器图表过滤读取应支持 id、componentCode 和历史 componentId');
assert.match(dashboardEditorSource, /class="toolbar-center editor-toolstrip"/, '编辑器应使用紧凑双层工具栏');
assert.match(dashboardEditorSource, /analysisSourcePrimaryMode[\s\S]*analysisSources/, '左侧来源面板主路径必须声明为分析表来源优先');
assert.match(dashboardEditorSource, /class="analysis-source-panel"/, '看板编辑器左侧必须渲染分析表来源面板');
assert.match(dashboardEditorSource, /class="analysis-table-search"/, '左侧来源面板必须提供分析表和图表搜索');
assert.match(dashboardEditorSource, /class="analysis-table-list"/, '左侧来源面板必须展示分析表列表');
assert.match(dashboardEditorSource, /class="analysis-chart-asset-list"/, '左侧来源面板必须展示可引用图表资产列表');
assert.doesNotMatch(dashboardEditorSource, /const simpleImage = ref<string>\(""\)/, '左侧空状态不能传空字符串图片，否则 Ant Empty 会显示破图图标');
assert.match(dashboardEditorSource, /const simpleImage = false/, '左侧空状态应显式关闭默认图片，保持白色编辑器界面干净');
assert.match(dashboardEditorSource, /getAnalysisChartAssets/, '看板编辑器必须从分析表图表资产接口读取可引用图表，而不是只解析 flowConfig 步骤');
assert.match(dashboardEditorSource, /setLayoutMode\('commandScreen'\)|layoutModeOptions[\s\S]*commandScreen/, '看板编辑器必须提供大屏布局模式入口');
assert.match(dashboardEditorSource, /setLayoutMode\('business'\)|layoutModeOptions[\s\S]*business/, '看板编辑器必须提供常规业务布局模式入口');
assert.doesNotMatch(dashboardEditorSource, /<a-tooltip title="图表">/, '顶部工具栏不能继续保留突兀的“图表”图标主入口');
assert.doesNotMatch(dashboardEditorSource, /<a-tooltip title="筛选器">/, '顶部工具栏不能继续保留突兀的“筛选器”图标主入口');
assert.doesNotMatch(dashboardEditorSource, /\.legacy-left\s*\{[\s\S]*display:\s*none/, '左侧目录不能继续被隐藏，否则管理端仍会出现大面积无用空白');
assert.match(dashboardEditorSource, /propertyTab[\s\S]*属性[\s\S]*外观[\s\S]*交互[\s\S]*动画/, '右侧属性面板应提供属性、外观、交互、动画四个标签');
assert.match(dashboardEditorSource, /<ChartAttr[\s\S]*:section="propertyTab"/, '图表属性内容应跟随右侧标签分区渲染');
assert.match(chartAttrSource, /props\.section === 'appearance'/, '图表标签与样式配置应归入外观标签');
assert.match(chartAttrSource, /props\.section === 'interaction'/, '图表联动与下钻应归入交互标签');
assert.match(dashboardEditorSource, /\.editor-toolstrip[\s\S]*border-top:/, '第二层工具栏应有清晰但轻量的分隔');
assert.doesNotMatch(dashboardEditorSource, /键盘布局调整|keyboard-layout-controls/, '右侧属性面板不应继续暴露无用的键盘布局调整块');
assert.doesNotMatch(
  dashboardEditorSource,
  /product-glass-/,
  '看板编辑器局部工作台不能继续复用主页玻璃变量，否则会残留青绿色污染',
);
assert.match(
  dashboardEditorSource,
  /\.dashboard-editor[^{]*\{[\s\S]*--editor-page-background:\s*#f5f7fb/,
  '看板编辑器外壳必须回到白色工作台变量，不能继续套主页玻璃背景',
);
assert.match(
  dashboardEditorSource,
  /\.editor-toolbar[^{]*\{[^}]*background:\s*var\(--editor-panel-background\)/,
  '看板编辑器顶部工具栏必须是白色编辑器面板',
);
assert.match(
  dashboardEditorSource,
  /\.canvas-workbench[^{]*\{[^}]*background:\s*var\(--editor-workbench-background\)/,
  '画布工作台外壳应使用中性白灰工作台，画布内部再承载大屏/业务主题',
);
assert.match(
  dashboardEditorSource,
  /\.dashboard-editor\s+:deep\(\.ant-input[\s\S]*background:\s*var\(--editor-input-background\)/,
  '看板编辑器必须在自身作用域内覆盖全局 Ant 输入框玻璃背景，避免右侧属性面板泛青',
);
assert.match(
  dashboardEditorSource,
  /\.dashboard-editor\s+:deep\(\.ant-select[^\n]*\.ant-select-selector[\s\S]*background:\s*var\(--editor-input-background\)/,
  '看板编辑器必须在自身作用域内覆盖全局 Ant 下拉框玻璃背景，避免右侧属性面板泛青',
);
assert.match(
  runtimeChartRendererSource,
  /runtime-chart-title[\s\S]*runtimeTitleText/,
  '共享 RuntimeChartRenderer 必须输出统一图表标题，避免紧凑 ECharts 配置把标题吞掉',
);
assert.match(
  runtimeChartRendererSource,
  /runtimeTitleMetrics/,
  '共享 RuntimeChartRenderer 必须按 renderScale 计算标题字号和高度，避免编辑器/用户端缩放后标题肉眼消失',
);
assert.match(
  runtimeChartRendererSource,
  /chartPlotContainer[\s\S]*runtimeTitleMetrics\.value\.height/,
  '共享 RuntimeChartRenderer 必须从图表容器扣除 DOM 标题高度，避免重复占位',
);
assert.match(
  runtimeChartRendererSource,
  /renderScale:\s*presentationRenderScale\.value/,
  '共享 RuntimeChartRenderer 必须把实际缩放传给 ChartViewport',
);
assert.match(
  runtimeChartRendererSource,
  /suppressInternalChartTitle[\s\S]*show:\s*false/,
  '共享 RuntimeChartRenderer 必须无条件关闭 ECharts 内部标题',
);
assert.match(
  runtimeChartRendererSource,
  /--runtime-title-font-size/,
  '共享 RuntimeChartRenderer 标题样式必须消费缩放后的标题字号变量',
);
assert.doesNotMatch(
  runtimeChartRendererSource,
  /\.runtime-chart-title\s*\{[^}]*font-size:\s*13px/,
  '共享 RuntimeChartRenderer 标题不能继续固定 13px，否则画布缩小时实际可见字号过小',
);
assert.match(
  chartComponentSource,
  /title:\s*resolveRuntimeChartTitle\(/,
  '看板编辑端 ChartSpec 必须用当前组件标题回填快照标题，避免分析表快照无标题时画布标题消失',
);
assert.doesNotMatch(
  dashboardStoreSource,
  /component\.attr\?\.isShow !== false[\s\S]*component\.pageId = targetPageId/,
  '布局切换不能批量改写可见组件 pageId，否则大屏和业务分页会互相污染',
);
assert.match(
  dashboardStoreSource,
  /materializeDashboardLayoutVariant/,
  '布局切换后必须通过共享布局实体化函数让当前布局槽位组件同页可见',
);
assert.match(
  portalDashboardSource,
  /materializeDashboardLayoutVariant/,
  '用户端必须复用共享布局实体化函数，避免编辑端和用户端渲染分叉',
);
assert.doesNotMatch(
  portalDashboardSource,
  /component\.pageId\s*=\s*currentPageId\.value/,
  '用户端不能在运行态批量改写可见组件 pageId，否则会污染分页并掩盖缺图',
);
assert.match(
  dashboardEditorSource,
  /function\s+resolveAnalysisChartAssetTitle[\s\S]*asset\.displayName[\s\S]*spec\.title/,
  '引用分析表图表资产时必须用 title/displayName/spec.title 统一回填标题，避免看板标题为空',
);
assert.match(
  dashboardEditorSource,
  /titleOverride:\s*assetTitle/,
  '分析表图表资产标题覆盖必须使用统一 fallback 后的 assetTitle',
);
assert.match(
  dashboardEditorSource,
  /Promise\.all\(\[\s*getDashboard\(id(?:,[^)]*)?\)[\s\S]*getDashboardConfig\(id(?:,[^)]*)?\)/,
  '编辑器详情与配置应并行加载',
);
assert.match(
  dashboardServiceSource,
  /normalizeDashboardCanvasStyleForLayout/,
  '后端保存、读取和发布运行态必须复用布局主题归一化，防止旧 clean-light 回流',
);
assert.match(
  dashboardServiceSource,
  /private coerceConfig[\s\S]*normalizeDashboardCanvasStyleForLayout/,
  '后端读取旧配置时必须按布局归一化 canvasStyle',
);
assert.match(
  dashboardServiceSource,
  /private normalizeConfig[\s\S]*normalizeDashboardCanvasStyleForLayout/,
  '后端保存配置时必须按布局归一化 canvasStyle 并落盘',
);
assert.match(
  dashboardServiceSource,
  /private dashboardConfigFromPublishBundle[\s\S]*normalizeDashboardCanvasStyleForLayout/,
  '用户端数据预览从发布快照还原配置时必须按发布 layoutMode 归一化 canvasStyle',
);
assert.match(
  publishBundleServiceSource,
  /normalizeSnapshotForLayout[\s\S]*normalizeDashboardCanvasStyleForLayout/,
  '发布候选构建前必须归一化快照主题，再生成 themeSnapshot',
);
assert.match(
  portalServiceSource,
  /dashboardConfigFromBundle[\s\S]*normalizeDashboardCanvasStyleForLayout/,
  '用户端详情接口必须返回按发布 layoutMode 归一化后的 canvasStyle',
);
assert.match(datasetEngineSource, /pendingQueries/, '数据引擎应复用相同指纹的在途查询，避免组件请求风暴');
assert.match(dashboardEditorSource, /initialPayload[\s\S]*const previewPromise = editorRequestCoordinator\.runAbortable[\s\S]*previewDashboard\(id,\s*initialPayload/, '编辑器首屏应在配置骨架后启动带 initialLoad 的组件级后台预览数据');
assert.doesNotMatch(loadEditorDataBlock, /await\s+previewPromise/, '编辑器配置加载完成后不得等待整板 preview 才解除 loading');
assert.match(loadEditorDataBlock, /const requestToken = editorRequestCoordinator\.beginComponentRequest\(initialComponentIds\)/, '编辑器首屏后台 preview 必须创建组件级请求 token，避免慢请求覆盖后续局部刷新');
assert.match(loadEditorDataBlock, /mergeInitialPreviewDataInBackground\(request,\s*requestToken,\s*initialComponentIds,\s*previewPromise\)/, '编辑器 preview 应带组件级请求代际在后台合并，不能阻塞壳层渲染');
assert.match(mergeInitialEditorPreviewBlock, /currentComponentIdsForRequest\(requestToken,\s*initialComponentIds\)/, '编辑器首屏 preview 成功和失败清理都必须按当前组件 scope 处理');
assert.match(mergeInitialEditorPreviewBlock, /currentComponentsFromResponse\(\s*requestToken,[\s\S]*previewComponents,[\s\S]*initialComponentIds/, '编辑器首屏 preview 成功合并必须过滤掉已被新请求接管的组件响应');
assert.match(mergeInitialEditorPreviewBlock, /mergeEditorPreviewData\([\s\S]*currentInitialComponentIds\)/, '编辑器首屏 preview 合并必须只影响仍属于该请求的组件');
assert.doesNotMatch(mergeInitialEditorPreviewBlock, /store\.componentData\.forEach\(\(component: any\) => \{\s*component\.previewPending = false;/, '编辑器首屏 preview 失败不能全量清理 pending');
assert.match(dashboardEditorSource, /async function mergeInitialPreviewDataInBackground[\s\S]*catch/, '编辑器后台 preview 失败必须降级处理，不能让页面进入主错误态');
assert.match(dashboardEditorSource, /previewData:/, '编辑器应把首屏预览结果按组件标识注入画布组件');
assert.match(dashboardEditorSource, /const previewPromise = editorRequestCoordinator\.runAbortable/, '编辑器应独立启动可取消的 preview 请求，不能让它阻塞配置渲染');
assert.match(dashboardEditorSource, /store\.loadConfig\([\s\S]*mergeInitialPreviewDataInBackground\(request,\s*requestToken,\s*initialComponentIds,\s*previewPromise\)/, '编辑器必须先载入配置，再后台合并 preview 数据');
assert.match(dashboardEditorSource, /mergeEditorPreviewData/, '编辑器应把延迟返回的整板数据局部合并到已渲染组件');
assert.match(chartComponentSource, /useInitialPreviewData/, '编辑器图表首挂载应直接使用整板预览数据，避免逐组件请求风暴');
assert.match(metricCardComponentSource, /useInitialPreviewData/, '编辑器指标卡首挂载应直接使用整板预览数据');
assert.match(metricCardComponentSource, /normalizeMetricCardConfig/, '编辑器指标卡必须兼容旧单指标并归一化多指标配置');
assert.match(metricCardComponentSource, /:items="renderItems"|renderItems/, '编辑器指标卡必须渲染全部指标');
assert.match(metricCardComponentSource, /resolveMetricConditionalStyle/, '编辑器指标卡必须使用共享最终显示值条件格式');
assert.match(metricCardComponentSource, /measures:\s*items\.map/, '编辑器指标卡必须一次查询全部指标，不能逐指标发请求');
assert.match(metricCardAttrSource, /metricCardLayout/, '指标卡属性面板必须支持四种布局');
assert.match(metricCardAttrSource, /metricItems/, '指标卡属性面板必须展示全部指标');
assert.match(metricCardAttrSource, /conditionalRules/, '指标卡属性面板必须展示逐指标条件规则摘要');
assert.match(metricCardAttrSource, /analysisTableId/, '分析表来源指标卡必须提示返回分析表修改定义');
assert.match(chartAttrSource, /DashboardFieldMappingModal/, '图表交互属性应接入独立跨源字段映射窗口');
assert.match(chartAttrSource, /openFieldMappingModal/, '无血缘或跨源目标应可打开字段映射窗口');
assert.match(fieldMappingModalSource, /来源字段/, '跨源映射窗口应明确选择来源字段');
assert.match(fieldMappingModalSource, /目标字段/, '跨源映射窗口应逐目标选择接收字段');
assert.match(fieldMappingModalSource, /validateDashboardFieldMapping/, '跨源映射保存前应复用共享类型兼容校验');
assert.match(fieldMappingModalSource, /mapping-error/, '字段缺失或类型不兼容时应展示可见错误');
assert.doesNotMatch(dashboardTypesSource, /ChartReadingPolicyDefaults|readingPolicy|labelDensity/, '编辑端类型不得保留已退役的阅读策略或标签密度');
assert.doesNotMatch(chartAttrSource, /图表阅读策略|标签密度|readingPolicy|labelDensity/, '图表属性面板不得保留已退役设置');
assert.doesNotMatch(analysisEditorSource, /标签密度|labelDensity/, '分析表图表设置不得保留标签密度');
assert.match(analysisEditorSource, /showLabel:\s*raw\.showLabel\s*!==\s*false/, '分析图表缺省显示标签且必须保留显式关闭');
assert.match(chartAttrSource, /vcAny\.showLabel\s*=\s*cfg\.showLabel\s*!==\s*false/, '看板导入分析图表时不得把缺省值变成显式关闭');
assert.match(chartAttrSource, /const cartesianChartTypes\s*=\s*new Set\([^)]*'bar'[^)]*'horizontalBar'[^)]*'line'[^)]*'area'[^)]*'combo'/s, '图表属性面板必须明确识别笛卡尔图标签硬契约');
assert.doesNotMatch(chartAttrSource, /label="显示数据标签"/, '图表属性面板不得恢复已退役的数据标签关闭入口');
assert.doesNotMatch(chartAttrSource, /label="显示横轴刻度"/, '图表属性面板不得恢复会隐藏类目标签的横轴刻度开关');
assert.match(chartComponentSource, /xLabelsVisible:\s*viewConfig\.showXAxisLabels\s*!==\s*false/, '看板桥接层必须把横轴开关写入 ChartVisualSpec');
assert.match(chartAttrSource, /sourceRef/, '图表属性面板应展示分析表图表资产来源引用');
assert.match(chartAttrSource, /sourceRevision/, '图表属性面板应展示来源版本');
assert.match(chartAttrSource, /lockSourceRevision/, '图表属性面板应提供锁定快照更新模式');
assert.match(dashboardLiveSyncSource, /lockSourceRevision/, '实时同步必须识别锁定快照模式');
assert.match(
  dashboardLiveSyncSource,
  /isSourceRevisionLocked[\s\S]*SOURCE_UPDATE_AVAILABLE[\s\S]*return next/,
  '锁定快照时实时同步只能提示有更新，不能合并分析表 owned 字段',
);
assert.match(chartAttrSource, /数据定义由分析表锁定|数据定义来自分析表/, '来源绑定图表必须明确提示数据定义只读');
assert.doesNotMatch(chartAttrSource, /<a-select v-model:value="linkedAnalysisId"[\s\S]*选择分析表图表/, '来源绑定图表不应再把重新选择分析图表作为主要数据定义编辑入口');
assert.match(dashboardTypesSource, /export type DashboardLayoutMode\s*=\s*'commandScreen'\s*\|\s*'business'/, '编辑端类型应声明两种 PC 布局模式');
assert.match(dashboardTypesSource, /layoutMode\?:\s*DashboardLayoutMode/, 'CanvasStyle 应保存布局模式');
assert.match(dashboardTypesSource, /sourceRef\?:/, 'ChartViewConfig 应保存图表资产 sourceRef');
assert.match(dashboardTypesSource, /chartSpecSnapshot\?:\s*ChartSpec/, 'ChartViewConfig 应保存图表定义快照');
assert.match(dashboardTypesSource, /queryPlanSnapshot\?:\s*QueryPlan/, 'ChartViewConfig 应保存查询计划快照');
assert.match(dashboardTypesSource, /dashboardOverrides\?:/, 'ChartViewConfig 应保存看板侧覆盖配置');
assert.match(dashboardStoreSource, /layoutMode:\s*'commandScreen'/, '默认画布应有大屏布局模式，兼容大屏主题原型');
assert.match(dashboardStoreSource, /function setLayoutMode/, '编辑器 Store 应提供布局模式切换动作');
const setLayoutModeBlock = sourceBlock(
  dashboardStoreSource,
  'function setLayoutMode',
  'function beginThemeTrial',
);
assert.match(setLayoutModeBlock, /rememberDashboardLayoutVisualState/, '布局模式切换前必须保存当前布局视觉状态');
assert.match(setLayoutModeBlock, /applyDashboardLayoutVisualState/, '布局模式切换必须优先恢复目标布局视觉状态');
assert.match(setLayoutModeBlock, /DEFAULT_LAYOUT_THEME_IDS\[mode\]/, '目标布局没有保存状态时才允许套用对应默认主题');
assert.match(setLayoutModeBlock, /materializeDashboardLayoutVariant/, '布局模式切换后必须实体化当前布局槽位组件，避免业务布局图表缺失');
assert.doesNotMatch(
  setLayoutModeBlock,
  /backgroundColor\s*=\s*canvasStyle\.value\.backgroundColor\s*\|\|/,
  '布局切换不能因为已有背景色而跳过视觉更新',
);

console.log('dashboard editor usability tests passed');
