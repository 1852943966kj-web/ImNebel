import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as echarts from 'echarts';
import { createDashboardFinalVisualQaGeometry } from './dashboardFinalVisualQaGeometry.mjs';

const editorShell = await readFile('apps/admin/src/editor-components/canvas/EditorComponent.vue', 'utf8');
const adminPreviewRenderer = await readFile('apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue', 'utf8');
const portalDashboard = await readFile('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');
const chartComponentSource = await readFile('apps/admin/src/editor-components/chart/Component.vue', 'utf8');
const adminMetricAdapter = await readFile('apps/admin/src/editor-components/metricCard/Component.vue', 'utf8');
const metricRenderer = await readFile('apps/shared/components/MetricCardRenderer.vue', 'utf8');
const stateShell = await readFile('apps/shared/components/DashboardComponentState.vue', 'utf8');
const visualQaScript = await readFile('scripts/dashboard_soft_signal_visual_check.mjs', 'utf8');
const finalVisualQaScript = await readFile('tools/dashboardFinalVisualQa.mjs', 'utf8');
const finalVisualQaGeometrySource = await readFile('tools/dashboardFinalVisualQaGeometry.mjs', 'utf8');

assert.match(editorShell, /data-component-id/, 'editor shell must expose a stable component id for real-page QA');
assert.match(editorShell, /data-runtime-state/, 'editor shell must expose a runtime state attribute for readiness checks');
assert.match(editorShell, /deriveDashboardComponentThemeRuntime/, 'editor shell must derive the same component runtime as preview and portal');
assert.match(editorShell, /dashboardVisualOverrides/, 'editor shell must apply component visual overrides through the whitelist path');
assert.doesNotMatch(editorShell, /SOFT_CARD_SHADOW|polishedShadow|polishedBorderColor/, 'editor shell must not keep old polished shadow/border fallback helpers');

for (const [surface, source] of [
  ['Admin editor', editorShell],
  ['Admin preview', adminPreviewRenderer],
  ['Portal', portalDashboard],
]) {
  assert.match(source, /resolveDashboardComponentSurface/, `${surface} 必须复用共享组件表面决策`);
  assert.match(source, /dashboardVisualOverrides/, `${surface} 必须保留显式组件表面覆盖`);
  assert.match(source, /backgroundColor:\s*surface\.backgroundColor/, `${surface} 必须应用共享背景结果`);
  assert.match(source, /border:\s*surface\.border/, `${surface} 必须应用共享边框结果`);
  assert.match(source, /boxShadow:\s*surface\.boxShadow/, `${surface} 必须应用共享阴影结果`);
}

assert.match(adminMetricAdapter, /clientWidth|offsetWidth/, 'Admin metric adapter must measure untransformed layout width before applying renderScale');
assert.match(adminMetricAdapter, /clientHeight|offsetHeight/, 'Admin metric adapter must measure untransformed layout height before applying renderScale');
assert.doesNotMatch(adminMetricAdapter, /getBoundingClientRect\(\)/, 'Admin metric adapter must not feed transformed DOMRect size into render metrics');
assert.match(metricRenderer, /data-metric-index/, 'metric renderer must expose per-item indexes for geometry parity capture');
assert.match(stateShell, /data-runtime-state/, 'shared state shell must expose normalized runtime state');
assert.match(stateShell, /\.dashboard-component-state\s*\{[^}]*display:\s*flex/s, 'shared state shell must be a flex container');
assert.match(stateShell, /\.dashboard-component-state\s*\{[^}]*flex-direction:\s*column/s, 'shared state shell must preserve vertical child layout');
assert.match(stateShell, /\.dashboard-component-state\s*\{[^}]*min-height:\s*0/s, 'shared state shell must preserve the flex height chain for ECharts children');
assert.match(stateShell, /\.dashboard-component-state\s*>\s*:slotted\(\*\)/, 'shared state shell must only flex the direct slot root');
assert.doesNotMatch(stateShell, /\.dashboard-component-state\s+:slotted\(\*\)/, 'shared state shell must not flex descendants inside the slot root');
assert.match(chartComponentSource, /dataErrorMessage/, 'chart query failures must keep the real error message instead of silently clearing data');
assert.match(chartComponentSource, /catch\s*\(\s*error\s*\)/, 'chart query catch blocks must receive the error object for visible diagnostics');

for (const endpoint of [
  /api\/admin\/dashboards\/\$\{dashboardId\}\/config/,
  /api\/admin\/dashboards\/\$\{dashboardId\}\/preview/,
  /api\/portal\/dashboards\/\$\{dashboardId\}\/data/,
  /api\/portal\/dashboards\/\$\{dashboardId\}(?!\/data|\/revisions|\/recent-view)/,
]) {
  assert.match(visualQaScript, endpoint, `visual QA script must route-overlay ${endpoint}`);
}
assert.match(visualQaScript, /page\.route/, 'visual QA script must use Playwright route overlays');
assert.match(visualQaScript, /route\.fetch/, 'visual QA route overlays must fetch original read responses before cloning');
assert.match(visualQaScript, /themeId['"]?\s*[:=]\s*['"]soft-signal['"]/, 'visual QA overlay must force soft-signal in memory');
assert.match(visualQaScript, /metricCardLayout['"]?\s*[:=]\s*['"]hero-support-2['"]/, 'visual QA overlay must force the selected metric layout in memory');
assert.match(visualQaScript, /visualQaFixtureComponents/, 'visual QA must inject read-only fixture components when the current dashboard is empty');
assert.match(visualQaScript, /visualQaRowsForComponent/, 'visual QA fixture components must include deterministic chart and metric rows');
assert.match(visualQaScript, /dashboard-center\/dashboards\/\$\{dashboardId\}\/editor/, 'visual QA must open the Admin editor page');
assert.match(visualQaScript, /dashboard-center\/dashboards\/\$\{dashboardId\}\/preview/, 'visual QA must open the Admin management preview page');
assert.match(visualQaScript, /dashboards\/\$\{dashboardId\}/, 'visual QA must open the Portal dashboard page');
assert.match(visualQaScript, /const adminPage = await browser\.newPage/, 'visual QA must keep Admin navigation on its own page');
assert.match(visualQaScript, /const portalPage = await browser\.newPage/, 'visual QA must keep Portal live-sync requests on a separate page');
assert.doesNotMatch(visualQaScript, /openAppPage\(page, portalBase/, 'visual QA must not navigate the Admin page across origins to the Portal');
assert.match(
  visualQaScript,
  /management:\s*['"][^'"]*\.dashboard-reading-grid__item\[data-component-id\][^'"]*\.dashboard-canvas-renderer__widget\[data-component-id\][^'"]*['"]/,
  'visual QA must wait for both Admin reading-grid and fixed-canvas item contracts',
);
assert.match(
  visualQaScript,
  /portal:\s*['"][^'"]*\.dashboard-reading-grid__item\[data-component-id\][^'"]*\.portal-widget-card\[data-component-id\][^'"]*['"]/,
  'visual QA must support both Portal reading-grid and fixed-canvas item contracts',
);
assert.doesNotMatch(visualQaScript, /\.preview-widget/, 'visual QA must not depend on the removed fixed Portal widget class');
assert.doesNotMatch(visualQaScript, /portal page is not accessible|Portal .*403.*阻塞|publishDashboard|publish-config/, 'visual QA must not treat draft portal access as a blocker or publish a dashboard');

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 1024, height: 640 },
]) {
  assert.match(
    visualQaScript,
    new RegExp(`width:\\s*${viewport.width}[^}]*height:\\s*${viewport.height}`),
    `visual QA must include ${viewport.width}x${viewport.height}`,
  );
}
assert.match(visualQaScript, /for\s*\(const\s+visualViewport\s+of\s+visualViewports\)/, 'visual QA must execute every configured viewport');
assert.match(visualQaScript, /setViewportSize/, 'visual QA must resize the real page for each viewport');
assert.match(visualQaScript, /visualViewport\??\.scale/, 'visual QA must verify visual viewport scale before measuring');
assert.match(visualQaScript, /devicePixelRatio/, 'visual QA must record device pixel ratio instead of compensating in app code');
assert.match(visualQaScript, /browserZoomPercent/, 'visual QA report must record the effective 100% browser zoom gate');

for (const field of [
  'overlaps',
  'minimumGap',
  'documentOverflowX',
  'minimumChartFontSize',
  'visibleDisclosureCount',
  'modalScrollContainers',
]) {
  assert.match(visualQaScript, new RegExp(field), `visual QA report must include ${field}`);
}
assert.match(visualQaScript, /overlaps\.length\s*>\s*0/, 'visual QA must fail card overlap');
assert.match(visualQaScript, /minimumGap\s*<\s*16/, 'visual QA must fail gaps below 16px');
assert.match(visualQaScript, /documentOverflowX/, 'visual QA must fail horizontal page overflow');
assert.match(visualQaScript, /minimumChartFontSize\s*<\s*12/, 'visual QA must fail chart text below 12px');
assert.match(visualQaScript, /modalScrollContainers\s*>\s*1/, 'visual QA must fail multiple modal scroll containers');

assert.match(visualQaScript, /exercisePortalWorkflow/, 'visual QA must exercise the Portal workflow rather than only capture screenshots');
assert.match(visualQaScript, /\.filter-component/, 'visual QA must exercise a real filter control');
assert.match(visualQaScript, /\.portal-chart-detail-button|\.portal-chart-toolbar__button/, 'visual QA must open focus/detail mode from a real chart control');
assert.match(visualQaScript, /role=.?tab|\[role=["']tab["']\]/, 'visual QA must switch the chart/detail tab');
assert.match(visualQaScript, /关闭图表详情/, 'visual QA must close focus mode through its accessible control');
assert.match(visualQaScript, /document\.activeElement/, 'visual QA must verify focus restoration after modal close');
assert.match(visualQaScript, /loginConsoleErrors/, 'visual QA must explicitly report login-page component resolution errors');

for (const artifact of [
  'portal-1920x1080.png',
  'portal-1440x900.png',
  'portal-1366x768.png',
  'portal-1024x640.png',
  'portal-focus-chart.png',
  'portal-focus-table.png',
]) {
  assert.match(visualQaScript, new RegExp(artifact.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `visual QA must write ${artifact}`);
}

for (const artifact of [
  'editor-ready.png',
  'management-ready.png',
  'portal-ready.png',
  'states-loading-empty-error-invalid.png',
  'linkage-refresh.png',
  'visual-contract.json',
]) {
  assert.match(visualQaScript, new RegExp(artifact.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `visual QA must write ${artifact}`);
}
assert.match(visualQaScript, /geometryMaxDelta/, 'visual QA report must include normalized metric geometry parity');
assert.match(visualQaScript, /componentScale/, 'visual QA must record canvas/component transform scale for metric geometry normalization');
assert.match(visualQaScript, /metricVisualRects/, 'visual QA must compare metric geometry in visual CSS px');
assert.match(visualQaScript, /metricWidthFillRatio/, 'visual QA must compare responsive metric width as fill ratio');
assert.match(visualQaScript, /assertChartProjectionIntegrity/, 'visual QA must reject missing or zero-size ECharts projections');
assert.match(visualQaScript, /height\s*<=\s*0|width\s*<=\s*0/, 'visual QA must explicitly fail zero-width or zero-height canvases');
assert.match(visualQaScript, /pixelContent|nonBlankPixels/, 'visual QA must verify rendered chart canvases contain nonblank pixels');
assert.match(visualQaScript, /readyChartsWithEmptyState/, 'visual QA must reject ready charts that also render an empty-state message');
assert.match(visualQaScript, /暂无数据/, 'visual QA must inspect chart state text for contradictory empty-state copy');
assert.match(visualQaScript, /tokenParity/, 'visual QA report must include computed token parity');
assert.match(visualQaScript, /chartOptionParity/, 'visual QA report must include ECharts option parity');
assert.match(visualQaScript, /consoleErrors/, 'visual QA report must include console error evidence');
assert.match(visualQaScript, /failedResponses|badResponses/, 'visual QA report must include failed HTTP response evidence');
assert.match(visualQaScript, /forbiddenWrites/, 'visual QA report must include forbidden write evidence');

assert.match(finalVisualQaScript, /createDashboardFinalVisualQaGeometry\.toString\(\)/, 'Final QA 必须向真实页面注入经过运行级测试的同一几何工厂');
assert.match(
  finalVisualQaScript,
  /portalPage\.goto\([^;]+waitUntil:\s*['"]domcontentloaded['"][^;]*\)/s,
  'Portal Final QA 必须以 DOM 就绪完成导航，避免持续版本轮询干扰 networkidle',
);
assert.doesNotMatch(
  finalVisualQaScript,
  /portalPage\.goto\([^;]+waitUntil:\s*['"]networkidle['"][^;]*\)/s,
  'Portal Final QA 不得把持续版本轮询期间的 networkidle 当作业务就绪条件',
);
assert.match(finalVisualQaScript, /waitForChart\(portalPage\)/, 'Portal Final QA 必须以真实图表出现作为业务就绪条件');
assert.match(
  finalVisualQaScript,
  /if\s*\(\s*message\.type\(\)\s*===\s*['"]error['"]\s*\)\s*evidence\.consoleErrors\.push\(\s*message\.text\(\)\s*\)/,
  'Final QA 必须把 console.error 写入 consoleErrors 证据',
);
assert.match(
  finalVisualQaScript,
  /message\.type\(\)\s*===\s*['"]warning['"][\s\S]*!isIgnorableConsoleWarning\(message\.text\(\)\)[\s\S]*evidence\.consoleWarnings\.push\(message\.text\(\)\)/,
  'Final QA 必须把非忽略 console.warn 写入 consoleWarnings 证据',
);
assert.match(
  finalVisualQaScript,
  /evidence\.failedApiResponses\.push\(\s*\{\s*status:\s*response\.status\(\),\s*url:\s*response\.url\(\)\s*\}\s*\)/,
  'Final QA 必须把失败 API 响应写入 failedApiResponses 证据',
);
assert.match(
  finalVisualQaScript,
  /assert\.deepEqual\(pageEvidence\.consoleErrors,\s*\[\]/,
  'Final QA 输出 ok:true 前必须拒绝任何控制台 error',
);
assert.match(
  finalVisualQaScript,
  /assert\.deepEqual\(pageEvidence\.consoleWarnings,\s*\[\]/,
  'Final QA 输出 ok:true 前必须拒绝任何控制台 warning',
);
assert.match(
  finalVisualQaScript,
  /assert\.deepEqual\(pageEvidence\.failedApiResponses,\s*\[\]/,
  'Final QA 输出 ok:true 前必须拒绝任何失败 API 响应',
);
assert.match(
  finalVisualQaScript,
  /const\s+samplingCanvas\s*=\s*document\.createElement\(['"]canvas['"]\)/,
  'Final QA 必须在独立的高频读取 canvas 上采样，不能直接反复读取 ECharts canvas',
);
assert.match(
  finalVisualQaScript,
  /samplingContext\?\.drawImage\(canvas,\s*0,\s*0\)/,
  'Final QA 像素采样前必须把 ECharts canvas 绘制到独立读取面',
);
assert.match(
  finalVisualQaScript,
  /samplingCanvas\.getContext\(\s*['"]2d['"],\s*\{\s*willReadFrequently:\s*true\s*\}\s*\)/,
  'Final QA 高频像素读取 context 必须显式启用 willReadFrequently',
);
assert.match(finalVisualQaScript, /geometry\.collectSeriesGeometry\(/, 'Final QA 必须从真实 series model 采集数据项几何');
assert.match(finalVisualQaScript, /geometry\.validateChartGeometry\(/, 'Final QA 必须执行共享几何断言');
assert.match(finalVisualQaScript, /expectedLabelTexts/, 'Final QA 必须从运行时 formatter 计算每个数据标签的期望原值');
assert.match(finalVisualQaGeometrySource, /绘制文本与格式化原值不一致/, 'Final QA 必须拒绝实际文本与格式化原值不一致');
assert.doesNotMatch(finalVisualQaScript, /__dashboardCompactDataLabelMarkers/, 'Final QA 不得保留紧凑编号标签通道');
assert.match(finalVisualQaScript, /plotBounds/, 'Final QA 必须从真实笛卡尔坐标系传入绘图区边界');
assert.match(finalVisualQaScript, /localLabelPairs/, 'Final QA 必须输出标签与数据点的局部绑定证据');
assert.match(
  finalVisualQaScript,
  /geometry\.validateChartGeometry\(\{[\s\S]*?axisTexts,[\s\S]*?legendTexts,/,
  'Final QA 必须把坐标轴和图例文本交给共享几何断言',
);
assert.match(
  finalVisualQaScript,
  /geometry\.validateChartGeometry\(\{[\s\S]*?navigatorBounds,[\s\S]*?legendBounds,/,
  'Final QA 必须把导航器和图例整体包围盒交给共享几何断言',
);
assert.match(
  finalVisualQaScript,
  /const legendVisible\s*=\s*Boolean\([\s\S]*?legendOption\?\.show\s*!==\s*false[\s\S]*?\)/,
  'Final QA 必须按 legend.show 区分真实可见图例与 micro 隐藏 model',
);
assert.match(
  finalVisualQaScript,
  /const legendBounds\s*=\s*legendVisible\s*\?\s*geometry\.toEvidenceRect/,
  'Final QA 不得将隐藏图例的残留 group 包围盒计入碰撞',
);
assert.match(finalVisualQaGeometrySource, /typeof item\?\.getComputedTransform === ['"]function['"][\s\S]*item\.getComputedTransform\(\)/, '真实文本证据必须读取 ZRender 全局变换');
assert.match(finalVisualQaGeometrySource, /rect\.applyTransform\(transform\)/, '真实文本包围盒必须应用 ZRender 全局变换');
assert.match(finalVisualQaGeometrySource, /getTextContent\?\.\(\)/, '数据标签必须从宿主元素的 textContent 采集');
assert.match(finalVisualQaGeometrySource, /dataIndex[\s\S]*expectedLabelCount[\s\S]*renderedLabelCount/, '几何证据必须按 dataIndex 记录并比较全量标签数量');
assert.match(finalVisualQaGeometrySource, /item\.label\.x\s*<\s*plotBounds\.x\s*-\s*1|item\.label\.y\s*<\s*plotBounds\.y\s*-\s*1/, 'QA 必须拒绝被左侧或顶部裁切的数据标签');
assert.match(finalVisualQaGeometrySource, /item\.label\.x\s*\+\s*item\.label\.width\s*>\s*plotBounds\.x\s*\+\s*plotBounds\.width\s*\+\s*1/, 'QA 必须拒绝右侧越界的数据标签');
assert.match(finalVisualQaGeometrySource, /item\.label\.y\s*\+\s*item\.label\.height\s*>\s*plotBounds\.y\s*\+\s*plotBounds\.height\s*\+\s*1/, 'QA 必须拒绝底部越界的数据标签');
assert.match(finalVisualQaGeometrySource, /fontSize/, 'QA 必须采集真实渲染字号');
assert.match(finalVisualQaGeometrySource, /categorySlotWidth[\s\S]*0\.48/, 'QA 必须验证标签中心未离开所属类目邻域');
assert.match(finalVisualQaGeometrySource, /validateLabelFontRecovery/, 'QA 必须提供容器放大后的字号恢复验证');
assert.match(finalVisualQaScript, /geometry\.resolvePlotBounds\(instance, metrics\)/, 'Final QA 必须通过 grid component 坐标系解析真实绘图区');
assert.match(finalVisualQaScript, /geometry\.validateLabelFontRecovery\(/, 'Final QA 必须实际调用严格字号恢复校验');
assert.doesNotMatch(finalVisualQaScript, /labelDensityMarker|__dashboardThemeLabelDensity/, 'Final QA 不得保留已删除的标签密度标记');
for (const field of [
  'sourceCategoryCount',
  'currentVisibleCategoryCount',
  'visibleDataRange',
  'seriesPointCounts',
  'adaptiveMode',
  'accessibleSummary',
  'resolvedBarGeometry',
  'legendBounds',
  'navigatorBounds',
  'nonBlankPixelRatio',
  'redrawCount',
  'resizeSettleMs',
  'navigator',
  'navigatorRequired',
  'disclosureText',
  'chartRect',
  'plotAreaRatio',
  'semanticBounds',
  'semanticAreaRatio',
  'axisTextBounds',
  'dataLabelBounds',
  'rightAxisFormatterSamples',
  'wrapperBackground',
  'wrapperBorderWidth',
  'wrapperBoxShadow',
]) {
  assert.match(finalVisualQaScript, new RegExp(field), `Final QA 必须输出 ${field}`);
}
assert.match(
  finalVisualQaScript,
  /combo\.series\.every\([\s\S]*?combo\.accessibleSummary\.includes/,
  '紧凑图隐藏图例时，Final QA 必须逐系列验证可访问身份摘要',
);
assert.match(finalVisualQaScript, /getComputedStyle\(wrapper\)/, 'Final QA 必须读取真实图表外壳 computed style');
assert.match(finalVisualQaScript, /willReadFrequently/, 'Final QA 必须忽略自身 Canvas2D 采样触发的浏览器性能 warning');
assert.match(finalVisualQaScript, /seriesPointCounts\.every/, 'Final QA 必须拒绝系列数据被裁剪');
assert.match(finalVisualQaScript, /dashboard-category-navigator/, 'Final QA 必须识别稳定 ID 的类目导航器');
assert.match(finalVisualQaScript, /navigatorCount,\s*chart\.navigatorRequired\s*\?\s*1\s*:\s*0/, 'Final QA 必须按共享几何输出判断是否需要系统导航器');
assert.match(finalVisualQaScript, /currentVisibleCategoryCount\s*<\s*sourceCategoryCount/, 'Final QA 必须以真实可见窗口小于源全集判断导航需求');
assert.doesNotMatch(finalVisualQaScript, /navigatorCapacity/, 'Final QA 不得保留第二套类目容量估算公式');
assert.match(finalVisualQaScript, /type:\s*['"]slider['"]/, 'Final QA 只接受 slider 类目导航器');
assert.match(finalVisualQaScript, /chart\.chartType\s*===\s*['"]horizontalBar['"]\s*\?\s*['"]vertical['"]\s*:\s*['"]horizontal['"]/, '横条图导航器必须为 vertical，普通柱、折线和组合图必须为 horizontal');
assert.doesNotMatch(finalVisualQaScript, /dataZoomCount\s*,\s*0/, 'Final QA 不得再拒绝唯一系统导航器');
assert.match(finalVisualQaScript, /page\.mouse\.move[\s\S]*page\.mouse\.down[\s\S]*page\.mouse\.up/, 'Final QA 必须通过真实鼠标拖动导航器');
assert.match(finalVisualQaScript, /instance\.on\(['"]datazoom['"]/, '鼠标拖动后必须监听 ECharts datazoom 事件');
assert.match(finalVisualQaScript, /startValue:\s*sourceCount\s*-\s*visibleCount[\s\S]*endValue:\s*sourceCount\s*-\s*1/, 'Final QA 必须 dispatchAction 到尾端验证源数据边界');
assert.match(finalVisualQaScript, /seriesPointCountsBefore[\s\S]*seriesPointCountsAfter/, '导航拖动前后必须证明系列源点数不变');
assert.match(finalVisualQaScript, /disclosureText\s*,\s*['"]['"]/, 'Final QA 必须拒绝 n\/N 披露文本');
assert.match(finalVisualQaScript, /plotAreaRatio\s*>=\s*minimumPlotRatioForChart/, 'Final QA 必须为纯数据绘图区保留独立下限');
assert.match(finalVisualQaScript, /semanticAreaRatio\s*>=\s*minimumRatioForSize/, 'Final QA 必须把图例和导航等语义带纳入整体空间利用率');
assert.match(finalVisualQaScript, /hasLegendBand\s*&&\s*hasNavigatorBand[\s\S]*0\.3/, '极矮图同时保留图例和导航时必须维持独立的 30% 纯 plot 下限');
assert.match(finalVisualQaScript, /hasLegendBand\s*\|\|\s*hasNavigatorBand[\s\S]*0\.36/, '极矮图只有一个外部语义带时必须维持独立的 36% 纯 plot 下限');
assert.match(finalVisualQaScript, /const COMPACT_CHART_HEIGHT\s*=\s*190/, 'Final QA 必须为缩放后的紧凑高度保留亚像素余量');
assert.match(finalVisualQaScript, /rect\.width\s*<=\s*COMPACT_CHART_WIDTH\s*\|\|\s*rect\.height\s*<=\s*COMPACT_CHART_HEIGHT\)\s*return\s*0\.42/, 'Final QA 必须按 compact 尺寸为标题、轴、图例和导航语义带使用独立面积阈值');
assert.match(finalVisualQaScript, /chartType\s*===\s*['"]horizontalBar['"][\s\S]*0\.5/, 'Final QA 必须把横条图的类目文字带纳入空间利用率分型');
assert.match(finalVisualQaScript, /wrapperBackground/, 'Final QA 必须验证 business 图表外壳透明');
assert.match(
  finalVisualQaScript,
  /portalLayoutIsBusiness[\s\S]*businessChartSurface:\s*portalLayoutIsBusiness/,
  'Portal Final QA 必须按发布布局模式决定是否要求透明，不能把 commandScreen 误判为 business',
);
assert.match(
  finalVisualQaScript,
  /commandScreenChartSurface:\s*!portalLayoutIsBusiness/,
  'Portal commandScreen 必须反向验证主题表面仍然存在',
);
assert.match(
  finalVisualQaScript,
  /const previewLayoutIsBusiness\s*=\s*savedConfig\.canvasStyle\?\.layoutMode\s*===\s*['"]business['"]/,
  '管理预览必须依据本次实际保存的布局模式选择表面合同',
);
assert.match(
  finalVisualQaScript,
  /assertChartEvidence\(['"]管理预览['"][\s\S]*businessChartSurface:\s*previewLayoutIsBusiness[\s\S]*commandScreenChartSurface:\s*!previewLayoutIsBusiness/,
  '管理预览不得把已保存的 commandScreen 误判为 business',
);
assert.match(finalVisualQaScript, /geometry\.validateComboSemantics\(/, 'Final QA 必须执行共享组合图系列语义校验');
assert.match(finalVisualQaScript, /charts\.filter\(\(chart\)\s*=>\s*chart\.chartType\s*===\s*['"]combo['"]\)\.forEach/, 'Final QA 必须逐一验证所有组合图');
assert.match(finalVisualQaGeometrySource, /series\.every\(\(item\)\s*=>\s*item\.labelVisible\)/, '组合图 QA 必须要求每个系列都显示数据标签');
assert.match(finalVisualQaGeometrySource, /filter\(\(item\)\s*=>\s*item\.type\s*===\s*['"]bar['"]\)[\s\S]*yAxisIndex\s*===\s*0/, '组合图柱体必须全部归属左轴');
assert.match(finalVisualQaGeometrySource, /filter\(\(item\)\s*=>\s*item\.type\s*===\s*['"]line['"]\)[\s\S]*yAxisIndex\s*===\s*1/, '组合图折线必须全部归属右轴');
assert.match(finalVisualQaScript, /barLabelPairs/, 'QA 必须输出横条条形与标签几何配对');
assert.match(finalVisualQaGeometrySource, /placement[\s\S]*outside-end[\s\S]*inside-end/, 'QA 必须逐数据识别横条标签的末端外置或内置位置');
assert.doesNotMatch(finalVisualQaGeometrySource, /categoryCount\s*<\s*21/, '当前可见窗口不允许按 21 类目阈值放宽相交验收');
assert.doesNotMatch(finalVisualQaGeometrySource, /left\.layer\.kind\s*===\s*['"]series['"]\s*&&\s*right\.layer\.kind\s*===\s*['"]series['"]\s*\)\s*continue/, '数据标签两两相交不得跳过');
assert.match(finalVisualQaGeometrySource, /currentVisibleCategoryCount/, '几何 slot 必须基于当前可见类目数');
assert.match(finalVisualQaGeometrySource, /textOverlapPairs\.push/, '所有文本相交必须保留精确证据');
assert.match(finalVisualQaGeometrySource, /navigatorOverlapPairs\.push/, '导航器跨层相交必须保留精确证据');
assert.match(finalVisualQaScript, /const adaptiveScenarioMatrix\s*=\s*\[/, 'Final QA 必须声明受控尺寸与类目场景矩阵');
assert.match(finalVisualQaScript, /async function runAdaptiveScenarioMatrix\(/, 'Final QA 必须实际执行受控尺寸与类目矩阵');
assert.match(finalVisualQaScript, /adaptiveScenarioMatrix\.map/, 'Final QA 必须逐一执行矩阵中的所有场景');
assert.match(finalVisualQaScript, /chart\.renderToSVGString\(\)/, '受控矩阵必须经过真实 ECharts SVG 渲染，不能只检查 option');
assert.match(finalVisualQaScript, /rawSeriesCounts/, '受控矩阵必须记录 ECharts 模型中的完整原始系列点数');
assert.match(finalVisualQaScript, /renderedElementCount/, '受控矩阵必须记录非空 SVG 图元证据');
assert.match(
  finalVisualQaScript,
  /report\.adaptiveScenarios\s*=\s*await runAdaptiveScenarioMatrix\(\)[\s\S]*report\.adaptiveScenarios\.length[\s\S]*adaptiveScenarioMatrix\.length/,
  'Final QA 报告必须证明八个声明场景全部执行完成',
);
for (const scenario of [
  ['bar', 720, 320, 6, 2],
  ['bar', 200, 150, 21, 2],
  ['combo', 200, 150, 163, 3],
  ['horizontalBar', 360, 240, 12, 1],
  ['horizontalBar', 100, 100, 163, 1],
  ['pie', 160, 160, 8, 1],
  ['gaugeFull', 160, 160, 1, 1],
  ['bar', 320, 220, 0, 2],
]) {
  const [type, width, height, categories, series] = scenario;
  assert.match(
    finalVisualQaScript,
    new RegExp(`type:\\s*['\"]${type}['\"][^}]*size:\\s*\\[${width},\\s*${height}\\][^}]*categories:\\s*${categories}[^}]*series:\\s*${series}`),
    `Final QA 必须覆盖 ${type} ${width}x${height} ${categories} 类目/${series} 系列`,
  );
}
assert.match(finalVisualQaScript, /runAdaptiveCapacitySequence/, 'Final QA 必须执行完整容量状态序列');
assert.match(finalVisualQaScript, /wide[\s\S]*compact[\s\S]*focused[\s\S]*smaller[\s\S]*expanded[\s\S]*restored/, '容量证据必须覆盖宽、缩小、中段、再缩小、放大和恢复邻域');
assert.match(finalVisualQaScript, /parentLimited[\s\S]*navigator/, '父画布上限不足时必须留下 slider 持续存在的证据');
assert.doesNotMatch(finalVisualQaScript, /width:\s*(?:19[3-9]\d|[2-9]\d{3,})/, '容量状态序列不得使用超过 1920px 产品画布边界的宽度');
assert.match(finalVisualQaScript, /exerciseComponentResize/, 'Final QA 必须执行真实组件手柄缩放');
for (const direction of ['e', 'se', 'nw']) {
  assert.match(finalVisualQaScript, new RegExp(`\\b${direction}:\\s*\\{\\s*x:`), `Final QA 必须拖动 ${direction} 手柄`);
}
assert.match(finalVisualQaScript, /resizeSettleMs\s*<=\s*200/, 'Final QA 必须拒绝超过 200ms 的缩放稳定时间');
assert.match(finalVisualQaScript, /componentSurfaceEvidence/, 'Final QA 必须采集 chart、metricCard、filter 三类业务表面');
assert.match(finalVisualQaScript, /metricOpacity/, 'Final QA 必须验证指标文字保持完全不透明');
assert.match(finalVisualQaScript, /filterControlBackground/, 'Final QA 必须验证筛选控件保留局部表面');
assert.match(finalVisualQaScript, /filterFocusRing/, 'Final QA 必须验证筛选控件焦点环');
assert.match(finalVisualQaScript, /verifySavedGeometryRoundTrip/, 'Final QA 必须执行保存、刷新、预览和 Portal 几何往返');
assert.match(finalVisualQaScript, /payloadJitter/, 'Final QA 必须证明运行时导航窗口不会污染保存载荷');

const geometry = createDashboardFinalVisualQaGeometry();

const semanticFootprint = geometry.resolveSemanticFootprint(551, 202, [
  { x: 62, y: 8, width: 359, height: 173 },
  { x: 449, y: 73, width: 96, height: 56 },
]);
assert.ok(semanticFootprint.areaRatio > 0.74, '右侧图例占用必须计入语义空间利用率');
assert.ok(semanticFootprint.areaRatio < 0.77, '语义占用率必须来自真实联合包围盒，不能直接视为满画布');
assert.deepEqual(semanticFootprint.bounds, { x: 62, y: 8, width: 483, height: 173 });

const compactRecoveryPairs = [{ seriesIndex: 0, dataIndex: 0, fontSize: 9 }];
assert.match(
  geometry.validateLabelFontRecovery(compactRecoveryPairs, compactRecoveryPairs).issues.join('\n'),
  /字号未恢复/,
  '有扩展空间时字号保持不变必须失败，不能把相等误判为恢复',
);
assert.deepEqual(
  geometry.validateLabelFontRecovery(compactRecoveryPairs, [{ seriesIndex: 0, dataIndex: 0, fontSize: 11 }]).issues,
  [],
  '同一数据点在扩展视窗中严格增大字号才算恢复',
);
const stableDenseFloor = geometry.validateLabelFontRecovery(
  compactRecoveryPairs,
  compactRecoveryPairs,
  { requireStrictGrowth: false },
);
assert.deepEqual(stableDenseFloor.issues, [], '极密图放大后维持 9px 可读下限且不下降时不得被误判失败');
assert.equal(stableDenseFloor.strictlyRecovered, false, '稳定在可读下限不能伪报为字号已恢复');
assert.match(
  finalVisualQaScript,
  /requireStrictGrowth:\s*false[\s\S]*strictlyRecoveredChartCount/,
  'Final QA 应逐图禁止字号下降，并记录严格恢复数量',
);
assert.doesNotMatch(finalVisualQaScript, /strictlyRecoveredChartCount\s*>\s*0/, 'Final QA 不得强制所有场景都必须出现字号严格增大');
assert.match(
  finalVisualQaScript,
  /const sharedLabelKeys\s*=\s*new Set[\s\S]*compact\.localLabelPairs\.filter[\s\S]*sharedLabelKeys\.has/,
  '字号恢复必须只比较缩放前后共同存在的原始数据点',
);
assert.match(
  finalVisualQaScript,
  /report\.navigation\.portalCompact\.atTail[\s\S]*report\.surfaces\.portal/,
  'Portal 字号恢复必须比较导航后的同一尾端邻域，不能混用拖动前首段',
);

function fakeRect(x, y, width, height) {
  return {
    x,
    y,
    width,
    height,
    clone() { return fakeRect(this.x, this.y, this.width, this.height); },
    applyTransform([scaleX, skewY, skewX, scaleY, translateX, translateY]) {
      const originalWidth = this.width;
      const originalHeight = this.height;
      const x1 = this.x * scaleX + this.y * skewX + translateX;
      const y1 = this.x * skewY + this.y * scaleY + translateY;
      this.x = x1;
      this.y = y1;
      this.width = Math.abs(originalWidth * scaleX) + Math.abs(originalHeight * skewX);
      this.height = Math.abs(originalWidth * skewY) + Math.abs(originalHeight * scaleY);
    },
  };
}

function fakeElement({
  rect,
  transform = [1, 0, 0, 1, 0, 0],
  text,
  paintedTexts,
  paintedSpans,
  textFontSize = 12,
  withoutTransform = false,
  ignored = false,
}) {
  const textContent = text == null ? null : fakeElement({ rect, transform, withoutTransform, text: null });
  if (textContent) {
    textContent.style = { text, fontSize: textFontSize };
    const spanDefinitions = paintedSpans ?? (paintedTexts ?? [text]).map((paintedText) => ({ text: paintedText }));
    const textSpans = spanDefinitions.map((span) => ({
      type: 'tspan',
      style: { text: span.text, fontSize: span.fontSize ?? textFontSize },
      ignore: span.ignore === true,
      invisible: span.invisible === true,
      getBoundingRect: () => fakeRect(
        (span.rect ?? rect).x,
        (span.rect ?? rect).y,
        (span.rect ?? rect).width,
        (span.rect ?? rect).height,
      ),
      ...(withoutTransform ? {} : { getComputedTransform: () => span.transform ?? transform }),
    }));
    textContent.childrenRef = () => textSpans;
    textContent._children = textSpans;
  }
  return {
    type: 'rect',
    style: {},
    ignore: ignored,
    getBoundingRect: () => fakeRect(rect.x, rect.y, rect.width, rect.height),
    ...(withoutTransform ? {} : { getComputedTransform: () => transform }),
    getTextContent: () => textContent,
  };
}

function fakeSeriesModel(elements, formattedLabels, rawIndexes) {
  return {
    getData: () => ({
      count: () => elements.length,
      hasValue: (index) => elements[index] !== null,
      getItemGraphicEl: (index) => elements[index],
      getRawIndex: (index) => rawIndexes?.[index] ?? index,
    }),
    getFormattedLabel: (index) => formattedLabels?.[index]
      ?? String(elements[index]?.getTextContent?.()?.style?.text ?? ''),
  };
}

const scaledRect = geometry.toEvidenceRect(fakeElement({
  rect: { x: 5, y: 4, width: 10, height: 8 },
  transform: [2, 0, 0, 2, 10, 20],
}), {
  hostX: 240,
  hostY: 120,
  cssWidth: 100,
  cssHeight: 50,
  logicalWidth: 200,
  logicalHeight: 100,
});
assert.deepEqual(scaledRect, {
  x: 10,
  y: 14,
  globalX: 250,
  globalY: 134,
  width: 10,
  height: 8,
  globalWidth: 10,
  globalHeight: 8,
  transformVerified: true,
});

const unverifiedRect = geometry.toEvidenceRect(fakeElement({
  rect: { x: 5, y: 4, width: 10, height: 8 },
  withoutTransform: true,
}), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
});
assert.equal(unverifiedRect.transformVerified, false, '缺少 getComputedTransform 时必须标记为不可验证');

const identityRect = geometry.toEvidenceRect(fakeElement({
  rect: { x: 5, y: 4, width: 10, height: 8 },
  transform: null,
}), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
});
assert.equal(identityRect.transformVerified, true, '可调用 getComputedTransform 返回 null 必须视为合法 identity');

const horizontalSeries = geometry.collectSeriesGeometry(fakeSeriesModel([
  fakeElement({ rect: { x: 20, y: 10, width: 80, height: 20 }, text: '80' }),
  fakeElement({ rect: { x: 20, y: 40, width: 50, height: 20 }, text: '50' }),
]), {
  hostX: 300,
  hostY: 200,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
}, 'bar');
assert.equal(horizontalSeries.expectedLabelCount, 2);
assert.equal(horizontalSeries.renderedLabelCount, 2);
assert.deepEqual(horizontalSeries.items.map((item) => item.dataIndex), [0, 1]);
assert.equal(horizontalSeries.items.every((item) => item.label && item.shape), true, '标签必须从宿主 getTextContent 按 dataIndex 配对');

const adaptiveHorizontalSeries = geometry.collectSeriesGeometry(fakeSeriesModel([
  fakeElement({
    rect: { x: 20, y: 10, width: 20, height: 20 },
    text: '20',
    paintedSpans: [{ text: '20', rect: { x: 44, y: 12, width: 18, height: 16 } }],
  }),
  fakeElement({
    rect: { x: 20, y: 50, width: 170, height: 20 },
    text: '170',
    paintedSpans: [{ text: '170', rect: { x: 158, y: 52, width: 26, height: 16 } }],
  }),
]), {
  hostX: 0,
  hostY: 0,
  cssWidth: 240,
  cssHeight: 100,
  logicalWidth: 240,
  logicalHeight: 100,
}, 'bar');
const adaptiveHorizontalValidation = geometry.validateChartGeometry({
  chartType: 'horizontalBar',
  width: 240,
  height: 100,
  plotBounds: { x: 0, y: 0, width: 220, height: 100 },
  sourceCategoryCount: 2,
  currentVisibleCategoryCount: 2,
  seriesGeometry: [adaptiveHorizontalSeries],
  axisTexts: [],
  legendTexts: [],
});
assert.deepEqual(
  adaptiveHorizontalValidation.issues,
  [],
  '横条 auto 标签必须允许短条末端外置、长条空间不足时内置',
);
assert.deepEqual(
  adaptiveHorizontalValidation.barLabelPairs.map((pair) => pair.placement),
  ['outside-end', 'inside-end'],
  'Final QA 必须逐数据输出横条标签的实际内外位置',
);

const misleadingParentTextSeries = geometry.collectSeriesGeometry(fakeSeriesModel([
  fakeElement({ rect: { x: 20, y: 10, width: 30, height: 12 }, text: '完整值一', paintedTexts: [''] }),
  fakeElement({ rect: { x: 60, y: 10, width: 30, height: 12 }, text: '完整值二', paintedTexts: ['01'] }),
  fakeElement({ rect: { x: 100, y: 10, width: 30, height: 12 }, text: '完整值三', paintedTexts: ['01'] }),
]), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
}, 'bar');
assert.equal(misleadingParentTextSeries.renderedLabelCount, 2, 'QA 必须按真实 tspan 拒绝父 Text 有值但实际空白的标签');
assert.deepEqual(misleadingParentTextSeries.items.map((item) => item.text), ['', '01', '01']);
assert.match(
  geometry.validateChartGeometry({ chartType: 'bar', width: 200, height: 100, seriesGeometry: [misleadingParentTextSeries] }).issues.join('\n'),
  /标签数量[\s\S]*格式化原值/,
  'QA 必须同时报告真实空白与绘制文本不等于格式化原值',
);

const childGeometrySeries = geometry.collectSeriesGeometry(fakeSeriesModel([
  fakeElement({
    rect: { x: 20, y: 10, width: 100, height: 40 },
    text: '父文本完整值',
    textFontSize: 12,
    paintedSpans: [{ text: '01', rect: { x: 54, y: 26, width: 8, height: 9 }, fontSize: 9 }],
  }),
]), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
}, 'bar');
assert.deepEqual(
  childGeometrySeries.items[0].label,
  {
    x: 54,
    y: 26,
    globalX: 54,
    globalY: 26,
    width: 8,
    height: 9,
    globalWidth: 8,
    globalHeight: 9,
    transformVerified: true,
    fontSize: 9,
  },
  'QA 的 bbox 与字号必须来自实际可见 tspan，而不是父 Text',
);

const hiddenChildSeries = geometry.collectSeriesGeometry(fakeSeriesModel([
  fakeElement({
    rect: { x: 20, y: 10, width: 100, height: 40 },
    text: '父文本不应回退',
    paintedSpans: [{ text: '01', rect: { x: 54, y: 26, width: 8, height: 9 }, fontSize: 9, ignore: true }],
  }),
]), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
}, 'bar');
assert.equal(hiddenChildSeries.renderedLabelCount, 0, '存在 tspan 但全部隐藏时不得回退父 Text');
assert.match(finalVisualQaScript, /nonTransparentSamples,[\s\S]*?plotBounds,/, 'Final QA 报告证据必须显式返回真实绘图区边界');

const validHorizontal = geometry.validateChartGeometry({
  chartType: 'horizontalBar',
  width: 200,
  height: 100,
  seriesGeometry: [horizontalSeries],
});
assert.deepEqual(validHorizontal.issues, []);
assert.equal(validHorizontal.barLabelPairs.length, 2);
assert.deepEqual(validHorizontal.barLabelPairs.map((pair) => pair.seriesIndex), [0, 0]);

const boundaryClampedVerticalSeries = {
  seriesType: 'bar',
  totalDataCount: 84,
  expectedLabelCount: 1,
  renderedLabelCount: 1,
  items: [{
    dataIndex: 0,
    text: '01',
    label: { x: 8, y: 20, width: 8, height: 9, fontSize: 9, transformVerified: true },
    shape: { x: 8, y: 30, width: 0, height: 20, transformVerified: true },
  }],
};
assert.deepEqual(
  geometry.validateChartGeometry({
    chartType: 'bar',
    width: 220,
    height: 160,
    plotBounds: { x: 8, y: 6, width: 204, height: 148 },
    categoryCount: 84,
    seriesGeometry: [boundaryClampedVerticalSeries],
  }).issues,
  [],
  '首尾标签按自身宽度钳制到绘图区边界时仍属于原类目',
);

const zeroWidthHorizontalSeries = structuredClone(boundaryClampedVerticalSeries);
zeroWidthHorizontalSeries.items[0].label = {
  ...zeroWidthHorizontalSeries.items[0].label,
  x: 8,
  y: 27,
  width: 8,
  height: 6,
};
assert.deepEqual(
  geometry.validateChartGeometry({
    chartType: 'horizontalBar',
    width: 220,
    height: 160,
    plotBounds: { x: 8, y: 6, width: 204, height: 148 },
    seriesGeometry: [zeroWidthHorizontalSeries],
  }).issues,
  [],
  '零宽横条标签必须围绕零值锚点做边界感知钳制，而不是被不可满足的条内规则拒绝',
);
const detachedZeroWidthHorizontalSeries = structuredClone(zeroWidthHorizontalSeries);
detachedZeroWidthHorizontalSeries.items[0].label.x += 12;
assert.match(
  geometry.validateChartGeometry({
    chartType: 'horizontalBar',
    width: 220,
    height: 160,
    plotBounds: { x: 8, y: 6, width: 204, height: 148 },
    seriesGeometry: [detachedZeroWidthHorizontalSeries],
  }).issues.join('\n'),
  /横条外侧标签脱离数据末端/,
  '零宽或极小横条仍必须拒绝脱离数值锚点的标签',
);

const overflowSeries = geometry.collectSeriesGeometry(fakeSeriesModel([
  fakeElement({ rect: { x: 180, y: 10, width: 40, height: 20 }, text: '220' }),
]), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
}, 'bar');
assert.match(
  geometry.validateChartGeometry({ chartType: 'bar', width: 200, height: 100, seriesGeometry: [overflowSeries] }).issues.join('\n'),
  /右侧越界/,
  '数据标签超出容器右边界时必须失败',
);

const ignoredHostSeries = geometry.collectSeriesGeometry(fakeSeriesModel([
  fakeElement({ rect: { x: 20, y: 10, width: 80, height: 20 }, text: '80', ignored: true }),
]), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
}, 'bar');
assert.equal(ignoredHostSeries.renderedLabelCount, 0, '忽略的宿主不得把 textContent 计为已渲染标签');

const overlappingLabels = [
  geometry.collectSeriesGeometry(fakeSeriesModel([
    fakeElement({ rect: { x: 20, y: 10, width: 60, height: 20 }, text: 'A' }),
  ]), {
    hostX: 0,
    hostY: 0,
    cssWidth: 200,
    cssHeight: 100,
    logicalWidth: 200,
    logicalHeight: 100,
  }, 'bar'),
  geometry.collectSeriesGeometry(fakeSeriesModel([
    fakeElement({ rect: { x: 50, y: 15, width: 60, height: 20 }, text: 'B' }),
  ]), {
    hostX: 0,
    hostY: 0,
    cssWidth: 200,
    cssHeight: 100,
    logicalWidth: 200,
    logicalHeight: 100,
  }, 'line'),
];
const overlappingValidation = geometry.validateChartGeometry({
  chartType: 'combo',
  width: 200,
  height: 100,
  sourceCategoryCount: 163,
  currentVisibleCategoryCount: 2,
  seriesGeometry: overlappingLabels,
});
assert.match(overlappingValidation.issues.join('\n'), /数据标签相交/, '当前导航窗口的数据标签相交必须失败');
assert.equal(overlappingValidation.labelOverlapPairs.length, 1, '相交证据仍必须输出精确标签对');
assert.equal(overlappingValidation.textOverlapPairs.length, 1, '数据标签相交必须进入统一文本相交证据');

const crossLayerValidation = geometry.validateChartGeometry({
  chartType: 'combo',
  width: 172,
  height: 48,
  axisTexts: [
    { text: '很长的类目一', x: 0, y: 28, width: 62, height: 40, transformVerified: true },
    { text: '很长的类目二', x: 28, y: 28, width: 62, height: 40, transformVerified: true },
  ],
  legendTexts: [
    { text: '实际花费', x: 42, y: 34, width: 48, height: 12, transformVerified: true },
  ],
  seriesGeometry: [geometry.collectSeriesGeometry(fakeSeriesModel([
    fakeElement({ rect: { x: 36, y: 22, width: 40, height: 14 }, text: '194.77万' }),
  ]), {
    hostX: 0,
    hostY: 0,
    cssWidth: 172,
    cssHeight: 48,
    logicalWidth: 172,
    logicalHeight: 48,
  }, 'bar')],
});
assert.match(crossLayerValidation.issues.join('\n'), /坐标轴文本.*底部越界/, '坐标轴文本越出图表底边必须失败');
assert.match(crossLayerValidation.issues.join('\n'), /坐标轴文本相交/, '当前视窗内坐标轴标签互相覆盖必须失败');
assert.match(crossLayerValidation.issues.join('\n'), /数据标签.*坐标轴文本相交/, '数据标签与坐标轴标签相撞必须失败');
assert.match(crossLayerValidation.issues.join('\n'), /图例文本.*坐标轴文本相交/, '图例与坐标轴标签相撞必须失败');

const axisSubPixelBoundaryValidation = geometry.validateChartGeometry({
  chartType: 'combo',
  width: 552,
  height: 203,
  axisTexts: [
    { text: '10,000.00万', x: -6.45, y: 49.32, width: 70.95, height: 11.7, transformVerified: true, fontSize: 11 },
  ],
  seriesGeometry: [],
});
assert.deepEqual(
  axisSubPixelBoundaryValidation.issues,
  [],
  '坐标轴文本半字号级亚像素外探不得被误判为真实越界',
);

const navigatorAxisCollision = geometry.validateChartGeometry({
  chartType: 'bar',
  width: 240,
  height: 170,
  navigatorBounds: [
    { x: 24, y: 132, width: 190, height: 20, transformVerified: true },
  ],
  axisTexts: [
    { text: '类目-1', x: 196, y: 128, width: 40, height: 10, transformVerified: true, fontSize: 9 },
  ],
});
assert.match(
  navigatorAxisCollision.issues.join('\n'),
  /导航器与坐标轴文本相交.*类目-1.*18.*6/,
  '旧 QA 漏检的 navigator:axis 相交必须输出精确交叠尺寸',
);

const navigatorLegendCollision = geometry.validateChartGeometry({
  chartType: 'combo',
  width: 240,
  height: 170,
  navigatorBounds: [
    { x: 24, y: 128, width: 190, height: 20, transformVerified: true },
  ],
  legendBounds: { x: 70, y: 140, width: 102.48, height: 21, transformVerified: true },
});
assert.match(
  navigatorLegendCollision.issues.join('\n'),
  /导航器与图例相交.*102\.48.*8/,
  '旧 QA 漏检的 navigator:legend 相交必须输出精确交叠尺寸',
);

const denseCrossLayerValidation = geometry.validateChartGeometry({
  chartType: 'combo',
  width: 989,
  height: 835,
  plotBounds: { x: 8, y: 8, width: 973, height: 761 },
  sourceCategoryCount: 163,
  currentVisibleCategoryCount: 1,
  axisTexts: [
    { text: '60.00万', x: 14, y: 546.57, width: 37.52, height: 10, transformVerified: true },
  ],
  seriesGeometry: [{
    seriesType: 'bar',
    expectedLabelCount: 1,
    renderedLabelCount: 1,
    totalDataCount: 163,
    items: [{
      dataIndex: 0,
      text: '60.29万',
      label: { x: 23.6, y: 546.52, width: 22.51, height: 9, fontSize: 9, transformVerified: true },
      shape: { x: 30, y: 550, width: 4, height: 100, transformVerified: true },
    }],
  }],
});
assert.match(denseCrossLayerValidation.issues.join('\n'), /数据标签.*坐标轴文本相交/, '当前可见窗口的跨层文本相交必须失败');
assert.equal(denseCrossLayerValidation.textOverlapPairs.length, 1, '极密跨层重叠仍必须输出精确证据');

const shallowCrossLayerValidation = geometry.validateChartGeometry({
  chartType: 'bar',
  width: 367.95,
  height: 127.18,
  plotBounds: { x: 6.31, y: 6.31, width: 355.32, height: 80.58 },
  sourceCategoryCount: 3,
  currentVisibleCategoryCount: 3,
  axisTexts: [
    { text: '12,000.00万', x: 10.31, y: 19.43, width: 35.33, height: 6, transformVerified: true },
  ],
  seriesGeometry: [{
    seriesType: 'bar',
    expectedLabelCount: 1,
    renderedLabelCount: 1,
    totalDataCount: 3,
    items: [{
      dataIndex: 0,
      text: '12,786.24万',
      label: { x: 39.66, y: 16.26, width: 35.33, height: 9, fontSize: 9, transformVerified: true },
      shape: { x: 52, y: 24, width: 48, height: 56, transformVerified: true },
    }],
  }],
});
assert.match(shallowCrossLayerValidation.issues.join('\n'), /数据标签.*坐标轴文本相交/, '浅绘图区的当前窗口跨层文本相交必须失败');
assert.equal(shallowCrossLayerValidation.textOverlapPairs.length, 1, '浅绘图区跨层重叠仍必须输出精确证据');

const twentyOneCategoryCrossLayerValidation = geometry.validateChartGeometry({
  chartType: 'combo',
  width: 367.95,
  height: 156.3,
  plotBounds: { x: 6.31, y: 6.31, width: 355.32, height: 109.22 },
  sourceCategoryCount: 21,
  currentVisibleCategoryCount: 1,
  axisTexts: [
    { text: '200.00万', x: 10.31, y: 94.33, width: 26.21, height: 6, transformVerified: true },
  ],
  seriesGeometry: [{
    seriesType: 'bar',
    expectedLabelCount: 1,
    renderedLabelCount: 1,
    totalDataCount: 21,
    items: [{
      dataIndex: 0,
      text: '0.04万',
      label: { x: 6.31, y: 96.56, width: 18.81, height: 9, fontSize: 9, transformVerified: true },
      shape: { x: 13, y: 97, width: 8, height: 2, transformVerified: true },
    }],
  }],
});
assert.match(twentyOneCategoryCrossLayerValidation.issues.join('\n'), /数据标签.*坐标轴文本相交/, '21 源类目但单一当前窗口的跨层文本相交仍必须失败');
assert.equal(twentyOneCategoryCrossLayerValidation.textOverlapPairs.length, 1);

const touchingLabels = [
  geometry.collectSeriesGeometry(fakeSeriesModel([
    fakeElement({ rect: { x: 20, y: 10, width: 40, height: 20 }, text: 'A' }),
  ]), {
    hostX: 0,
    hostY: 0,
    cssWidth: 200,
    cssHeight: 100,
    logicalWidth: 200,
    logicalHeight: 100,
  }, 'bar'),
  geometry.collectSeriesGeometry(fakeSeriesModel([
    fakeElement({ rect: { x: 60, y: 10, width: 40, height: 20 }, text: 'B' }),
  ]), {
    hostX: 0,
    hostY: 0,
    cssWidth: 200,
    cssHeight: 100,
    logicalWidth: 200,
    logicalHeight: 100,
  }, 'line'),
];
assert.deepEqual(
  geometry.validateChartGeometry({ chartType: 'combo', width: 200, height: 100, seriesGeometry: touchingLabels }).issues,
  [],
  '标签矩形仅边界接触时必须允许通过',
);

const zoomedViewportSeries = geometry.collectSeriesGeometry(fakeSeriesModel([
  fakeElement({ rect: { x: 20, y: 10, width: 40, height: 20 }, text: '40' }),
  fakeElement({ rect: { x: 70, y: 10, width: 50, height: 20 }, text: '50' }),
  fakeElement({ rect: { x: 220, y: 10, width: 60, height: 20 }, text: '60', ignored: true }),
  fakeElement({ rect: { x: 290, y: 10, width: 70, height: 20 }, text: '70', ignored: true }),
]), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
}, 'bar', { start: 0, end: 1 });
assert.equal(zoomedViewportSeries.expectedLabelCount, 2, 'dataZoom 只应验收 category 轴当前可见索引');
assert.equal(zoomedViewportSeries.renderedLabelCount, 2);
assert.deepEqual(
  geometry.validateChartGeometry({ chartType: 'bar', width: 200, height: 100, seriesGeometry: [zoomedViewportSeries] }).issues,
  [],
  '视窗外被 ECharts ignore 的标签不应被误报为缺失或越界',
);

const filteredViewportSeries = geometry.collectSeriesGeometry(fakeSeriesModel([
  fakeElement({ rect: { x: 20, y: 10, width: 40, height: 20 }, text: '40' }),
  fakeElement({ rect: { x: 70, y: 10, width: 50, height: 20 }, text: '41' }),
], undefined, [40, 41]), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
}, 'bar', { start: 40, end: 41 }, {
  expectedLabelTexts: Object.assign([], { 40: '40', 41: '41' }),
});
assert.deepEqual(filteredViewportSeries.items.map((item) => item.dataIndex), [40, 41], 'filter 模式必须把系列内部索引映射回源索引');
assert.equal(filteredViewportSeries.expectedLabelCount, 2, '非零起点窗口必须验收全部当前标签');
assert.equal(filteredViewportSeries.renderedLabelCount, 2);
assert.deepEqual(
  geometry.validateChartGeometry({
    chartType: 'bar',
    width: 200,
    height: 100,
    sourceCategoryCount: 163,
    currentVisibleCategoryCount: 2,
    seriesGeometry: [filteredViewportSeries],
  }).issues,
  [],
  'filter 模式的尾端窗口不得因内部索引重排被误报缺失',
);

assert.match(
  geometry.validateChartGeometry({
    chartType: 'bar',
    width: 200,
    height: 100,
    seriesGeometry: [geometry.collectSeriesGeometry(fakeSeriesModel([
      fakeElement({ rect: { x: 20, y: 10, width: 80, height: 20 }, text: '80', withoutTransform: true }),
    ]), {
      hostX: 0,
      hostY: 0,
      cssWidth: 200,
      cssHeight: 100,
      logicalWidth: 200,
      logicalHeight: 100,
    }, 'bar')],
  }).issues.join('\n'),
  /缺少全局变换/,
  'getComputedTransform 方法缺失时 validator 必须失败',
);

const outsideCenterSeries = geometry.collectSeriesGeometry(fakeSeriesModel([
  fakeElement({ rect: { x: 20, y: 10, width: 20, height: 20 }, text: '1234567890' }),
]), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
}, 'bar');
outsideCenterSeries.items[0].label.x = 70;
assert.match(
  geometry.validateChartGeometry({ chartType: 'horizontalBar', width: 200, height: 100, seriesGeometry: [outsideCenterSeries] }).issues.join('\n'),
  /横条外侧标签脱离数据末端/,
  '横条标签远离条形末端时必须失败',
);

const exactBoundarySeries = structuredClone(outsideCenterSeries);
exactBoundarySeries.items[0].shape = { ...outsideCenterSeries.items[0].shape, x: 20, width: 20, transformVerified: true };
exactBoundarySeries.items[0].label = { ...outsideCenterSeries.items[0].label, width: 10, transformVerified: true };
exactBoundarySeries.items[0].label.x = 44;
const outsideEndValidation = geometry.validateChartGeometry({
  chartType: 'horizontalBar',
  width: 200,
  height: 100,
  seriesGeometry: [exactBoundarySeries],
});
assert.deepEqual(outsideEndValidation.issues, [], '横条标签紧贴末端外侧时必须通过');
assert.equal(outsideEndValidation.barLabelPairs[0].placement, 'outside-end');

const nestedLabelHost = fakeElement({ rect: { x: 40, y: 20, width: 4, height: 4 }, text: '42' });
const nestedRoot = {
  traverse(visitor) { visitor(nestedLabelHost); },
  getTextContent: () => null,
};
const nestedSeries = geometry.collectSeriesGeometry(fakeSeriesModel([nestedRoot]), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
}, 'line');
assert.equal(nestedSeries.renderedLabelCount, 1, 'line/area 嵌套 symbolPath 的 textContent 必须被采集');

const missingLabel = geometry.collectSeriesGeometry(fakeSeriesModel([
  fakeElement({ rect: { x: 20, y: 10, width: 80, height: 20 } }),
]), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
}, 'bar');
assert.match(
  geometry.validateChartGeometry({ chartType: 'horizontalBar', width: 200, height: 100, seriesGeometry: [missingLabel] }).issues.join('\n'),
  /标签数量/,
  '非空横条缺少标签时必须失败',
);

assert.deepEqual(
  geometry.validateChartGeometry({
    chartType: 'horizontalBar',
    width: 200,
    height: 100,
    seriesGeometry: [geometry.collectSeriesGeometry(fakeSeriesModel([]), {
      hostX: 0,
      hostY: 0,
      cssWidth: 200,
      cssHeight: 100,
      logicalWidth: 200,
      logicalHeight: 100,
    }, 'bar')],
  }).issues,
  [],
  '空横条允许没有几何证据',
);

assert.deepEqual(
  geometry.validateChartGeometry({
    chartType: 'gauge',
    width: 200,
    height: 100,
    seriesGeometry: [missingLabel],
  }).issues,
  [],
  '仪表详情不是 series.data 标签，不应套用逐点标签几何验收',
);

const secondHorizontalSeries = geometry.collectSeriesGeometry(fakeSeriesModel([
  fakeElement({ rect: { x: 30, y: 70, width: 60, height: 20 }, text: '60' }),
]), {
  hostX: 0,
  hostY: 0,
  cssWidth: 200,
  cssHeight: 100,
  logicalWidth: 200,
  logicalHeight: 100,
}, 'bar');
const multipleHorizontal = geometry.validateChartGeometry({
  chartType: 'horizontalBar',
  width: 200,
  height: 100,
  seriesGeometry: [horizontalSeries, secondHorizontalSeries],
});
assert.deepEqual(multipleHorizontal.issues, []);
assert.deepEqual(multipleHorizontal.barLabelPairs.map((pair) => pair.seriesIndex), [0, 0, 1]);

const realHorizontalChart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 400, height: 240 });
realHorizontalChart.setOption({
  animation: false,
  grid: { left: 80, right: 20, top: 20, bottom: 30 },
  xAxis: { type: 'value' },
  yAxis: { type: 'category', data: ['A', 'B'] },
  series: [{ type: 'bar', label: { show: true, position: 'inside', fontSize: 18 }, data: [80, 50] }],
});
assert.deepEqual(
  geometry.resolvePlotBounds(realHorizontalChart, {
    cssWidth: 200,
    cssHeight: 120,
    logicalWidth: 400,
    logicalHeight: 240,
  }),
  { x: 40, y: 10, width: 150, height: 95 },
  '真实 ECharts 绘图区必须从 grid component coordinateSystem 读取并换算为 CSS px',
);
const realHorizontalGeometry = geometry.collectSeriesGeometry(
  realHorizontalChart.getModel().getSeries()[0],
  {
    hostX: 240,
    hostY: 120,
    cssWidth: 200,
    cssHeight: 120,
    logicalWidth: 400,
    logicalHeight: 240,
  },
  'bar',
);
const realHorizontalValidation = geometry.validateChartGeometry({
  chartType: 'horizontalBar',
  width: 200,
  height: 120,
  seriesGeometry: [realHorizontalGeometry],
});
assert.deepEqual(realHorizontalValidation.issues, [], '真实 ECharts 横条的 null identity transform 必须通过');
assert.equal(realHorizontalValidation.barLabelPairs.length, 2, '真实 ECharts 横条必须按 dataIndex 完整配对');
realHorizontalChart.dispose();

const comboEvidence = [
  { series: [{ type: 'bar', yAxisIndex: 0, labelVisible: true }, { type: 'line', yAxisIndex: 1, labelVisible: true }] },
  { series: [{ type: 'bar', yAxisIndex: 1, labelVisible: true }, { type: 'line', yAxisIndex: 1, labelVisible: true }] },
].map((combo) => geometry.validateComboSemantics(combo));
assert.deepEqual(comboEvidence[0], []);
assert.match(comboEvidence[1].join('\n'), /柱体存在非左轴系列/, '第二个组合图的轴归属错误也必须被识别');

console.log('dashboard real-page visual QA source contract passed');
