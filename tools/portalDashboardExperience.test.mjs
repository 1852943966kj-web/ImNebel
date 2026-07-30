import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [source, sharedPresentationSource, sharedPresentationResolverSource, appSource, loginSource, packageSource, readingQaSource] = await Promise.all([
  readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8'),
  readFile('apps/shared/components/DashboardCanvasPresentationRenderer.vue', 'utf8'),
  readFile('apps/shared/dashboardCanvasPresentation.ts', 'utf8'),
  readFile('apps/portal/src/App.vue', 'utf8'),
  readFile('apps/portal/src/views/LoginView.vue', 'utf8'),
  readFile('apps/portal/package.json', 'utf8'),
  readFile('tools/portalDashboardReadingQa.mjs', 'utf8'),
]);
const portalPackage = JSON.parse(packageSource);
const portalReadingShellCss = source.match(/\.portal-reading-shell\s*\{([\s\S]*?)\n\}/)?.[1] || '';
const businessCanvasPanelCss = cssBody('.dashboard-layout--business .dashboard-canvas-panel');
const businessReadingShellCss = cssBody('.dashboard-layout--business .portal-reading-shell');
const dashboardViewCss = cssBody('.dashboard-view');
const dashboardToolbarCss = cssBody('.dashboard-toolbar');
const portalFilterChipBarCss = cssBody('.portal-filter-chip-bar');
const filterComponentControlCss = source.match(/\.filter-component :deep\(\.ant-select-selector\),[\s\S]*?\.filter-component :deep\(\.ant-input-affix-wrapper\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';
const focusModalTemplate = source.match(/<a-modal[\s\S]*?<\/a-modal>/)?.[0] || '';
const chartStateTemplate = source.match(/<RuntimeChartRenderer[\s\S]*?<\/RuntimeChartRenderer>/)?.[0] || '';

function cssBody(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return source.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1] || '';
}

assert.match(source, /ref="previewBodyRef"/, '门户预览应测量真实内容容器');
assert.match(source, /previewBodySize/, '门户阅读网格应使用内容容器尺寸');
assert.doesNotMatch(source, /PORTAL_MAX_READABLE_SCALE/, '门户不应继续保留整体画布缩放上限');
assert.doesNotMatch(source, /--portal-chart-font-weight|var\(--portal-chart-font-weight\)/, '门户端不得再保留独立图表字体权重优化 token');
assert.doesNotMatch(source, /textShadow|textShadowBlur/, '门户端不得再单独后处理图表文字阴影');
assert.doesNotMatch(source, /min-height:\s*520px/, '门户看板不应在短屏强制撑高页面');
assert.doesNotMatch(source, /viewportWidth\.value - 72/, '门户缩放不应依赖窗口硬编码留白');
assert.match(source, /dashboard-spin > :deep\(\.ant-spin-nested-loading\)/, '门户应把 Ant Spin 的真实中间容器撑满可用高度');

assert.match(
  source,
  /const detailRes = await apiGet[\s\S]*const revision = revisionIdentityFromDetail[\s\S]*const dataRes = await requestCoordinator\.run/,
  '门户应先从详情取得 publishRevision，再发起数据请求',
);
assert.match(
  source,
  /const candidate = buildPortalDashboardSnapshot\(detail, initialData, currentResponseComponents\);[\s\S]*assertExpectedPortalRevision\(candidate\.revision[\s\S]*commitPortalSnapshot\(candidate\)/,
  '门户应在详情和数据版本一致后原子提交完整候选快照',
);
assert.doesNotMatch(
  source,
  /dashboard\.value = detailRes\.data[\s\S]*const dataRes = await requestCoordinator\.run/,
  '门户不得在数据请求完成前写入半成品页面状态',
);

assert.match(source, /refreshingComponentIds/, '门户联动应立即标记受影响组件');
assert.match(source, /MIN_REFRESH_FEEDBACK_MS\s*=\s*180/, '门户刷新提示应至少保留 180ms');
assert.match(source, /setRefreshingComponents\([\s\S]*finally[\s\S]*clearRefreshingComponents/, '门户刷新态应在请求完成后清理');
assert.match(source, /DashboardCanvasPresentationRenderer/, '门户阅读页必须通过共享画布承载器展示组件');
assert.match(source, /DashboardFilterRenderer/, '门户筛选器必须委托共享运行时控件渲染');
assert.match(source, /publishRevision:\s*revision\.publishRevision/, '门户动态筛选选项请求必须绑定当前已提交发布版本');
assert.match(source, /response\.data\.options/, '门户必须从统一 API 包络的 data 中读取筛选选项');
assert.doesNotMatch(source, /\[comp\.id\]:\s*\{\s*options:\s*response\.options/, '门户不得把 API 包络误当作筛选选项业务对象');
assert.match(source, /PORTAL_FILTER_OPTION_CONCURRENCY\s*=\s*3/, '门户动态选项必须采用固定小并发，避免串行阻塞和请求尖峰');
assert.match(source, /markPortalFilterOptionsLoading\([\s\S]*await runBoundedAsyncPool\(/, '门户必须先把全部动态控件标记为加载中，再启动有界并发请求');
assert.doesNotMatch(
  source,
  /for \(const comp of components\.value\.filter[\s\S]{0,220}await loadPortalFilterOptions/,
  '门户不得继续串行等待每个动态筛选选项请求',
);
assert.doesNotMatch(source, /function retryPortalFilterOptions[\s\S]{0,220}\+\+filterOptionLoadGeneration/, '单个筛选器重试不得取消同版本其他筛选器的并发加载');
assert.match(sharedPresentationSource, /dashboard-canvas-presentation__refresh-indicator[\s\S]*正在联动更新/, '共享画布承载器必须展示非阻塞联动更新提示');
assert.match(
  readingQaSource,
  /refreshIndicatorCollisionCount/,
  '真实 Portal 联动验收必须测量刷新标记与指标文字碰撞，不能只凭截图主观判断',
);
assert.match(source, /normalizeMetricCardConfig/, '门户指标卡必须兼容旧单指标并归一化多指标配置');
assert.match(source, /resolveMetricConditionalStyle/, '门户指标卡必须使用共享最终显示值条件格式');
assert.match(source, /RuntimeChartRenderer/, '门户指标卡必须通过共享 RuntimeChartRenderer 渲染');
assert.match(source, /metricRenderItems\(comp\)/, '门户指标卡必须渲染全部指标');
assert.match(source, /metricLayout\(comp,\s*widget\)/, '门户指标卡必须应用共享六布局 solver');
assert.match(
  source,
  /function metricRenderMetrics\(_?comp:[\s\S]*?createRenderMetrics\(widget\.runtimeContainer,\s*1,\s*window\.devicePixelRatio/,
  '门户指标卡必须用共享 widget 的发布画布逻辑尺寸求解布局，外层画布缩放只改变视觉投影，不参与内部排版',
);
assert.doesNotMatch(
  source,
  /function metricRenderMetrics\(comp:[\s\S]*?createRenderMetrics\(componentPixelSize\(comp\)/,
  '门户指标卡不得用缩放后的像素尺寸求解布局，避免与管理预览比例漂移',
);

assert.match(source, /DashboardCanvasPresentationRenderer/, '门户用户端应使用编辑端同源共享画布舞台');
assert.match(source, /type PortalReadingMode\s*=\s*['"]adaptive['"]\s*\|\s*['"]authored['"]/, '门户必须显式建模自适应阅读与原始布局阅读');
assert.match(source, /portalReadingModeOptions/, '门户必须提供可操作的阅读模式选择器');
assert.match(source, /:layout-mode="portalCanvasLayoutMode"/, '门户阅读模式必须驱动共享 renderer 的布局模式');
assert.match(source, /:framing="portalCanvasFraming"/, '门户原始布局模式必须驱动共享 authored framing');
assert.match(source, /:scale-override="portalCanvasScaleOverride"/, '门户原始布局模式必须保持 1:1 逻辑尺寸');
assert.match(sharedPresentationSource, /dashboard-canvas-presentation__canvas/, '共享画布承载器应按发布画布尺寸渲染 canvas');
assert.match(sharedPresentationSource, /data-dashboard-camera/, '共享阅读 viewport 必须暴露 camera 验收证据');
assert.match(sharedPresentationSource, /dashboard-canvas-presentation__surface-background/, '发布背景必须由共享根 viewport 唯一持有');
assert.match(sharedPresentationResolverSource, /resolveDashboardCanvasFitScale/, '门户应通过共享 resolver 按可用视窗缩放整张编辑端画布');
assert.match(source, /resolveDashboardLayoutMode/, '门户必须按发布 layoutMode 区分大屏和常规业务布局');
assert.match(source, /portalLayoutMode/, '门户必须保留发布布局模式状态');
assert.match(source, /dashboard-layout--\$\{portalLayoutMode\.value\}/, '门户根布局必须输出 layoutMode class，便于大屏/业务样式分流');
assert.match(
  sharedPresentationResolverSource,
  /Math\.min\(availableWidth\s*\/\s*canvasWidth,\s*availableHeight\s*\/\s*canvasHeight\)/,
  '常规业务布局缩放必须同时使用剩余宽高，完整发布画布优先于单轴放大',
);
assert.doesNotMatch(
  source,
  /portalLayoutMode\.value\s*===\s*["']business["'][\s\S]*Math\.max\(0\.62,\s*availableWidth\s*\/\s*canvasWidth\)/,
  '常规业务布局不得只按宽度缩放后再依赖页面滚动补偿高度不足',
);
assert.match(source, /dashboard-toolbar/, '门户看板标题、操作与分页应位于顶部工具栏，保留大画布阅读区');
assert.match(source, /portal-inline-directory/, '阅读路由应把目录入口压进看板工具栏同一行');
assert.match(source, /portal-secondary-actions/, '阅读路由应提供更多操作菜单承载次要操作，避免 1280px 桌面宽度下挤出第二行');
assert.match(
  source,
  /<section\s+v-if="portalLayoutMode\s*===\s*['"]business['"]"[\s\S]*class="dashboard-toolbar"/,
  '大屏 commandScreen 模式下 toolbar 不应占据文档流挤压画布，业务布局才保留顶部工具栏',
);
assert.doesNotMatch(source, /dashboard-side-panel/, '门户用户端不得使用侧边信息栏压缩看板画布');
assert.match(source, /dashboard-canvas-panel/, '门户看板画布应独立占用下方主阅读区域');
assert.match(sharedPresentationSource, /DashboardReadingGrid/, '门户 adaptive 阅读必须通过共享 renderer 的统一阅读 Grid，不得在页面内复制布局算法');
assert.doesNotMatch(source, /resolvePortalPresentationLayout/, '门户不得继续使用旧 presentation layout 计算');
assert.doesNotMatch(source, /resolvePortalWidgetChrome/, '门户不得继续继承固定组件坐标');
assert.match(source, /resolvePortalFilterChips/, '门户应把筛选和联动状态展示为可清除 chips');
assert.match(source, /portal-reading-shell/, '门户用户端应有网页化 reading shell');
assert.match(source, /portal-reading-shell--adaptive/, '门户必须为 adaptive 阅读路径暴露明确的滚动所有权');
assert.match(source, /portal-reading-shell--authored/, '门户必须为 authored 1:1 阅读路径暴露明确的滚动所有权');
assert.match(
  source,
  /\.dashboard-layout--business\s+\.portal-reading-shell--adaptive,\s*\n\.dashboard-layout--business\s+\.portal-reading-shell--authored\s*\{[\s\S]*?overflow:\s*auto/,
  '业务布局的后置样式不得把两种阅读路径重新覆盖成 hidden，1:1 必须由唯一阅读容器滚动',
);
assert.doesNotMatch(businessCanvasPanelCss, /overflow:\s*auto|overflow-y:\s*auto/, '业务阅读模式不应让 canvas panel 成为第二个页面纵向滚动所有者');
assert.doesNotMatch(businessReadingShellCss, /overflow:\s*auto|overflow-y:\s*auto/, '业务阅读模式不应让 reading shell 成为第三个页面纵向滚动所有者');
assert.doesNotMatch(businessReadingShellCss, /min-height:\s*640px/, '业务阅读模式不得用固定 min-height 撑出额外滚动条');
assert.match(dashboardToolbarCss, /flex-direction:\s*row/, '桌面阅读栏应压缩为单行布局，避免挤压完整画布');
assert.doesNotMatch(dashboardToolbarCss, /flex-direction:\s*column/, '桌面阅读栏不得默认拆成多行纵向信息块');
assert.match(dashboardToolbarCss, /max-height:\s*56px/, '桌面阅读栏高度应压缩到 56px 内，保证 720p 视口优先展示画布');
assert.match(portalFilterChipBarCss, /flex-direction:\s*row/, '筛选和联动 chips 应在阅读栏内横向排列');
assert.doesNotMatch(portalFilterChipBarCss, /flex-direction:\s*column/, '筛选 chips 不得把阅读栏撑成纵向列表');
assert.match(source, /portal-filter-chip/, '门户应展示当前筛选或联动条件 chip');
assert.match(source, /clearPortalChip/, '门户应支持按 chip 清除筛选或联动');
assert.match(appSource, /portal-header__brand[\s\S]*portal-navigation/, '用户端门户框架应恢复顶部目录导航');
assert.doesNotMatch(appSource, /portal-sider|portal-area-card|sider-user-card/, '用户端门户框架不得复刻原型侧边栏布局');
assert.doesNotMatch(source, /class="preview-canvas"/, '用户端不应继续以 preview-canvas 作为主要视觉语义');
assert.doesNotMatch(source, /portal-preview-refresh-spin/, '用户端 presentation shell 不应残留 preview 动画命名');
assert.doesNotMatch(source, /buildChartPresentationResult/, '用户端页面不得直接接入阅读优化图表展示规则');
assert.doesNotMatch(source, /resolveChartReadingPolicy|ChartReadingPolicy|ResolvedChartReadingPolicy/, '用户端页面不得直接使用阅读策略裁剪图表');
assert.doesNotMatch(source, /sourceIndexMap/, '用户端页面不得直接维护 Top N 映射，映射应封装在共享 renderer 内');
assert.doesNotMatch(source, /FULL_DATA_CHART_READING_PREFERENCE|chartReadingPreferences|toggleChartReadingPreference|setChartReadingPreference/, '用户端不得再保留显示全部/阅读偏好状态');
assert.doesNotMatch(source, /chartDisclosureText|portal-chart-disclosure/, '用户端不得再显示摘要裁剪披露');
assert.match(source, /RuntimeChartRenderer/, '用户端图表应通过共享 renderer 使用编辑端同源运行时 option');
assert.doesNotMatch(source, /function chartOptionFor/, '用户端不应保留页面级 chartOptionFor 分叉路径');
assert.doesNotMatch(source, /buildRuntimeChartOption/, '用户端页面不应直接调用 runtime option builder');
assert.match(source, /chartSpecSnapshot\?\.version\s*===\s*2/, '用户端图表必须优先使用发布冻结的 chartSpecSnapshot');
assert.match(source, /queryPlanSnapshot/, '用户端组件元数据必须保留发布冻结的 queryPlanSnapshot');
assert.match(source, /sourceRef/, '用户端组件元数据必须保留发布冻结的 sourceRef');
assert.match(source, /themeSnapshot:\s*dashboard\.value\?\.themeSnapshot/, '用户端渲染 token 必须消费发布 themeSnapshot，而不是只按 themeId 重算');
assert.match(source, /transparentReadingComponentKinds/, '用户端阅读模式应显式声明透明组件集合');
assert.match(source, /transparentReadingComponentKinds[\s\S]*metricCard[\s\S]*filter/, '指标卡和筛选器外层应透明化，避免污染发布画布背景');
assert.match(source, /backgroundColor:\s*transparentReadingComponentKinds\.has\(comp\.innerType\)[\s\S]*transparent/, '透明组件外层背景必须由共享样式函数统一处理');
assert.match(filterComponentControlCss, /background:\s*var\(--portal-filter-control-surface\)\s*!important/, '筛选控件内部背景必须覆盖全局 Ant 产品玻璃背景');
assert.match(filterComponentControlCss, /border-color:\s*var\(--portal-filter-control-border\)\s*!important/, '筛选控件内部边框必须覆盖全局 Ant 产品玻璃边框');
assert.match(source, /portal-state-card/, '门户应使用统一状态卡展示空态和错误态');
assert.match(source, /当前条件下暂无数据/, '门户筛选无数据时应给出明确原因');
assert.match(
  chartStateTemplate,
  /<template #empty>[\s\S]*<a-empty/,
  '图表已有数据且无需披露说明时，不得同时渲染空态并挤占图表高度',
);
assert.doesNotMatch(
  chartStateTemplate,
  /<a-empty\s+v-else\b/,
  '图表空态不得错误绑定到披露说明的 v-if 分支',
);
assert.match(source, /数据加载失败，请重试/, '门户请求失败时应给出可理解错误');
assert.match(source, /正在加载看板数据/, '门户加载态应说明正在加载看板数据');
assert.match(source, /portal-widget-card__state/, '组件级状态应位于卡片内部');
assert.doesNotMatch(source, /focusedChartId|focusedView|focusContentSize|portalChartAxisFontSize|FOCUS_HORIZONTAL_ROW_HEIGHT/, '用户端不得再保留额外阅读/放大状态');
assert.doesNotMatch(source, /portal-chart-toolbar/, '用户端不得再叠加旧图表阅读工具栏');
assert.match(source, /class="portal-chart"/, '门户图表外层应保留稳定 chart 容器，内部由共享 renderer 管理 ECharts 与状态说明');
assert.match(cssBody('.portal-chart'), /position:\s*relative/, '门户 chart 容器应作为披露与空态的定位上下文');
assert.match(cssBody('.portal-chart'), /overflow:\s*hidden/, '门户 chart 容器应限制图表内部溢出，避免布局污染相邻组件');
assert.match(source, /page-switcher__tabs/, '分页按钮区应独立横向滚动，避免挤掉分页状态');
assert.match(source, /page-switcher__status/, '分页状态和下一页按钮应保持可见');
assert.doesNotMatch(source, /aria-label="精简标签"|title="精简标签"|CompressOutlined/, '门户图表工具栏不得再显示精简标签按钮');
assert.doesNotMatch(source, /aria-label="标准阅读"|title="标准阅读"|BarsOutlined/, '门户图表工具栏不得再显示标准阅读按钮');
assert.match(source, /buildChartDetailTable/, '用户端明细必须使用共享投影函数');
assert.match(source, /portal-chart-adjacent-summary/, '图表 DOM 邻近位置必须保留同一结论摘要');

const focusModalTableStyles = source.match(
  /\.portal-chart-focus-modal__table[\s\S]*?\.portal-filter-chip-bar/,
)?.[0] || '';
for (const selector of [
  '.portal-chart-focus-modal__table :deep(.ant-table)',
  '.portal-chart-focus-modal__table :deep(.ant-table-container)',
  '.portal-chart-focus-modal__table :deep(.ant-table-content)',
  '.portal-chart-focus-modal__table :deep(.ant-table-thead > tr > th)',
  '.portal-chart-focus-modal__table :deep(.ant-table-tbody > tr > td)',
  '.portal-chart-focus-modal__table :deep(.ant-table-tbody > tr.ant-table-row:hover > td)',
  '.portal-chart-focus-modal__table :deep(.ant-pagination-item)',
  '.portal-chart-focus-modal__table :deep(.ant-pagination-item-active)',
]) {
  assert.ok(focusModalTableStyles.includes(selector), `门户图表明细弹窗必须覆盖 Ant Table 玻璃样式：${selector}`);
}
for (const token of [
  '--product-glass-table-header-background',
  '--product-glass-table-row-background',
  '--product-glass-table-row-hover-background',
  '--product-glass-control-background',
  '--product-glass-border',
  '--product-glass-inner-border',
  '--product-text-primary',
  '--product-text-secondary',
]) {
  assert.ok(focusModalTableStyles.includes(token), `门户图表明细弹窗表格必须消费统一玻璃 token：${token}`);
}

assert.equal(portalPackage.dependencies?.echarts, '^6.1.0', 'Portal 必须直接声明 echarts 运行时依赖');
assert.equal(portalPackage.dependencies?.['vue-echarts'], '^8.0.1', 'Portal 必须直接声明 vue-echarts 运行时依赖');

const appIconImports = appSource.match(/import\s*\{([\s\S]*?)\}\s*from\s*['"]@ant-design\/icons-vue['"]/)?.[1] || '';
assert.match(appIconImports, /UserOutlined/, 'Portal App 必须显式导入 UserOutlined');
assert.match(appIconImports, /LogoutOutlined/, 'Portal App 必须显式导入 LogoutOutlined');
assert.match(appSource, /isDashboardReadingRoute/, 'Portal App 应识别发布看板阅读路由');
assert.match(appSource, /portal-layout--reading/, '发布看板阅读路由应切换为中性外层阅读 surface');
assert.match(appSource, /product-glass-shell[\s\S]*portal-layout--reading/, '阅读路由外层 class 应从 App 根布局统一控制，不能在看板页私自补丁');
assert.match(appSource, /portal-layout--reading \.portal-header\s*\{[\s\S]*?display:\s*none/, '发布看板阅读路由不得再让全局目录栏单独占一整行');
const portalReadingLayoutCss = appSource.match(/\.portal-layout--reading\s*\{([\s\S]*?)\n\}/)?.[1] || '';
assert.match(portalReadingLayoutCss, /background:\s*var\(--portal-reading-outer-background\)/, '阅读路由外层背景应使用中性 token，避免产品玻璃主题污染发布画布');
assert.match(portalReadingLayoutCss, /height:\s*100dvh/, '阅读路由必须建立唯一的完整视口高度');
assert.match(appSource, /portal-layout--reading \.portal-main-shell[\s\S]*?height:\s*100%[\s\S]*?min-height:\s*0/, '阅读态主壳必须透传完整高度而不是重复扣减');
assert.match(appSource, /portal-layout--reading \.portal-content[\s\S]*?height:\s*100%[\s\S]*?min-height:\s*0/, '阅读态内容层必须透传完整高度而不是重复扣减');
assert.doesNotMatch(dashboardViewCss, /height:\s*calc\(100dvh\s*-/, '桌面门户看板页不得重复从视口高度扣减外壳尺寸');
assert.match(
  source,
  /@media \(max-width:\s*767px\)\s*\{[\s\S]*?\.dashboard-view\s*\{[\s\S]*?height:\s*calc\(100dvh\s*-\s*120px\)/,
  '移动端不在本轮范围内，必须保留原有 120px 高度扣减规则',
);
const loginIconImports = loginSource.match(/import\s*\{([\s\S]*?)\}\s*from\s*['"]@ant-design\/icons-vue['"]/)?.[1] || '';
assert.match(loginIconImports, /UserOutlined/, 'Portal 登录页必须显式导入 UserOutlined');
assert.match(loginIconImports, /LockOutlined/, 'Portal 登录页必须显式导入 LockOutlined');

const chartComponentImports = source.match(/import\s*\{([\s\S]*?)\}\s*from\s*['"]echarts\/components['"]/)?.[1] || '';
const echartsUseBody = source.match(/use\(\[([\s\S]*?)\]\);/)?.[1] || '';
assert.doesNotMatch(chartComponentImports, /DataZoomComponent/, 'Portal 不应再为了阅读态导入 DataZoomComponent');
assert.doesNotMatch(echartsUseBody, /DataZoomComponent/, 'Portal 不应再为了阅读态注册 DataZoomComponent');
assert.doesNotMatch(source, /font-size:\s*11px/, 'Portal 普通 UI 不应继续使用 11px 文本');
assert.doesNotMatch(source, /#94a3b8/i, 'Portal 普通次要文本不应继续使用低对比度灰色');

console.log('portal dashboard experience tests passed');
