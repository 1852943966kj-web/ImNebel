import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [source, appSource, loginSource, packageSource] = await Promise.all([
  readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8'),
  readFile('apps/portal/src/App.vue', 'utf8'),
  readFile('apps/portal/src/views/LoginView.vue', 'utf8'),
  readFile('apps/portal/package.json', 'utf8'),
]);
const portalPackage = JSON.parse(packageSource);
const portalReadingShellCss = source.match(/\.portal-reading-shell\s*\{([\s\S]*?)\n\}/)?.[1] || '';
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
  /dashboard\.value = detailRes\.data[\s\S]*components\.value = normalizeComponents\([\s\S]*const dataRes = await requestCoordinator\.run/,
  '门户应先渲染详情中的组件配置，再请求数据',
);

assert.match(source, /refreshingComponentIds/, '门户联动应立即标记受影响组件');
assert.match(source, /MIN_REFRESH_FEEDBACK_MS\s*=\s*180/, '门户刷新提示应至少保留 180ms');
assert.match(source, /setRefreshingComponents\([\s\S]*finally[\s\S]*clearRefreshingComponents/, '门户刷新态应在请求完成后清理');
assert.match(source, /portal-widget-card__refresh-indicator/, '门户应展示非阻塞联动更新提示');
assert.match(source, /normalizeMetricCardConfig/, '门户指标卡必须兼容旧单指标并归一化多指标配置');
assert.match(source, /resolveMetricConditionalStyle/, '门户指标卡必须使用共享最终显示值条件格式');
assert.match(source, /RuntimeChartRenderer/, '门户指标卡必须通过共享 RuntimeChartRenderer 渲染');
assert.match(source, /metricRenderItems\(comp\)/, '门户指标卡必须渲染全部指标');
assert.match(source, /metricLayout\(comp\)/, '门户指标卡必须应用共享六布局 solver');
assert.match(
  source,
  /function metricRenderMetrics\(comp:[\s\S]*?createRenderMetrics\(componentLogicalSize\(comp\),\s*1,\s*window\.devicePixelRatio/,
  '门户指标卡必须用发布画布逻辑尺寸求解布局，外层画布缩放只改变投影尺寸',
);
assert.doesNotMatch(
  source,
  /function metricRenderMetrics\(comp:[\s\S]*?createRenderMetrics\(componentPixelSize\(comp\)/,
  '门户指标卡不得用缩放后的像素尺寸求解布局，避免与管理预览比例漂移',
);

assert.match(source, /portal-presentation-stage/, '门户用户端应使用编辑端同源固定画布舞台');
assert.match(source, /portal-presentation-canvas/, '门户用户端应按发布画布尺寸渲染');
assert.match(source, /presentationFitScale/, '门户应按可用视窗缩放整张编辑端画布');
assert.match(source, /resolveDashboardLayoutMode/, '门户必须按发布 layoutMode 区分大屏和常规业务布局');
assert.match(source, /portalLayoutMode/, '门户必须保留发布布局模式状态');
assert.match(source, /dashboard-layout--\$\{portalLayoutMode\.value\}/, '门户根布局必须输出 layoutMode class，便于大屏/业务样式分流');
assert.match(
  source,
  /portalLayoutMode\.value\s*===\s*["']business["'][\s\S]*availableWidth\s*\/\s*canvasWidth/,
  '常规业务布局缩放必须优先保证横向可读宽度，不能被可用高度压到过小',
);
assert.match(source, /dashboard-toolbar/, '门户看板标题、操作与分页应位于顶部工具栏，保留大画布阅读区');
assert.match(
  source,
  /<section\s+v-if="portalLayoutMode\s*===\s*['"]business['"]"[\s\S]*class="dashboard-toolbar"/,
  '大屏 commandScreen 模式下 toolbar 不应占据文档流挤压画布，业务布局才保留顶部工具栏',
);
assert.doesNotMatch(source, /dashboard-side-panel/, '门户用户端不得使用侧边信息栏压缩看板画布');
assert.match(source, /dashboard-canvas-panel/, '门户看板画布应独立占用下方主阅读区域');
assert.doesNotMatch(source, /DashboardReadingGrid/, '门户不应再把发布看板改投影成阅读 Grid');
assert.doesNotMatch(source, /resolveAdaptiveDashboardLayout/, '门户不应再对编辑端排布做自适应重排');
assert.doesNotMatch(source, /resolvePortalPresentationLayout/, '门户不得继续使用旧 presentation layout 计算');
assert.doesNotMatch(source, /resolvePortalWidgetChrome/, '门户不得继续继承固定组件坐标');
assert.match(source, /resolvePortalFilterChips/, '门户应把筛选和联动状态展示为可清除 chips');
assert.match(source, /portal-reading-shell/, '门户用户端应有网页化 reading shell');
assert.match(portalReadingShellCss, /overflow:\s*hidden/, '门户固定画布应缩放适配全局视图');
assert.doesNotMatch(portalReadingShellCss, /overflow-y:\s*auto/, '门户固定画布不应要求纵向滚动才能看全局');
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
  /\.portal-chart-focus-modal__table[\s\S]*?\.portal-widget-card__refresh-indicator/,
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
