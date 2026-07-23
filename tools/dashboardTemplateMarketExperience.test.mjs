import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function readSource(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return '';
    throw error;
  }
}

const previewSource = await readSource('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue');
const rendererSource = await readSource('apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue');
const cardSource = await readSource('apps/admin/src/views/dashboard-center/template-market/DashboardTemplateCard.vue');
const marketSource = await readSource('apps/admin/src/views/dashboard-center/template-market/DashboardTemplateMarket.vue');
const templatePreviewSource = await readSource('apps/admin/src/views/dashboard-center/template-market/DashboardTemplatePreview.vue');
const applyWizardSource = await readSource('apps/admin/src/views/dashboard-center/template-market/DashboardTemplateApplyWizard.vue');
const dashboardServiceSource = await readSource('apps/admin/src/services/dashboardCenter.ts');
const dashboardsViewSource = await readSource('apps/admin/src/views/dashboard-center/DashboardsView.vue');
const chartSource = await readSource('apps/admin/src/editor-components/chart/Component.vue');
const metricSource = await readSource('apps/admin/src/editor-components/metricCard/Component.vue');
const filterSource = await readSource('apps/admin/src/editor-components/filter/Component.vue');
const visualCheckSource = await readSource('scripts/dashboard_template_market_visual_check.mjs');

function sourceBlock(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `缺少 ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  return source.slice(start, end >= 0 ? end : source.length);
}

function assertPreviewOnlyGuard(source, functionName, endMarker, remoteMarkers) {
  const block = sourceBlock(source, `async function ${functionName}`, endMarker);
  const guardIndex = block.indexOf('previewOnly');
  assert.ok(guardIndex >= 0, `${functionName} 必须显式识别 previewOnly`);
  const returnIndex = block.indexOf('return', guardIndex);
  assert.ok(returnIndex > guardIndex, `${functionName} 必须在 previewOnly 分支提前返回`);
  for (const marker of remoteMarkers) {
    const remoteIndex = block.indexOf(marker);
    assert.ok(remoteIndex < 0 || guardIndex < remoteIndex, `${functionName} 必须在 ${marker} 之前拦截模板预览`);
  }
}

function cssRule(source, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = source.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
  assert.ok(match, `缺少样式规则 ${selector}`);
  return match[1];
}

function cssProperty(source, selector, property) {
  const rule = cssRule(source, selector);
  const match = rule.match(new RegExp(`${property}\\s*:\\s*([^;]+)`));
  assert.ok(match, `${selector} 缺少 ${property}`);
  return match[1].trim();
}

function relativeLuminance(hex) {
  const channels = hex.replace('#', '').match(/.{2}/g).map((value) => Number.parseInt(value, 16) / 255);
  const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground, background) {
  const light = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const dark = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (light + 0.05) / (dark + 0.05);
}

assert.match(
  previewSource,
  /import\s+DashboardCanvasRenderer\s+from\s+["']\.\/DashboardCanvasRenderer\.vue["']/,
  '管理预览必须使用共享 Admin 画布渲染器',
);
assert.match(
  previewSource,
  /<DashboardCanvasRenderer[\s\S]*?:components="currentComponents"[\s\S]*?:canvas-style="canvasStyleConfig"[\s\S]*?layout-mode="adaptive"[\s\S]*?:viewport="previewBodySize"[\s\S]*?:refreshing-component-ids="refreshingComponentIds"[\s\S]*?readonly[\s\S]*?\/>/,
  '管理预览必须把当前页组件、画布样式、视口与刷新状态交给自适应渲染器',
);
assert.doesNotMatch(previewSource, /componentMap|loadPreviewComponents|resolvePreviewComponent/);
assert.doesNotMatch(previewSource, /\bmarkRaw\b|\bshallowRef\b/);

assert.match(rendererSource, /defineProps<\{[\s\S]*?components:\s*EditorComponent\[\][\s\S]*?canvasStyle:\s*CanvasStyle[\s\S]*?scale\?:\s*number[\s\S]*?layoutMode\?:\s*'canvas'\s*\|\s*'adaptive'[\s\S]*?viewport\?:[\s\S]*?refreshingComponentIds\?:\s*Set<string>[\s\S]*?readonly\?:\s*boolean/);
assert.match(rendererSource, /DashboardCanvasBackground/);
assert.match(rendererSource, /:data-component-id="comp\.id"/);
assert.match(rendererSource, /<component\s+:is="resolvePreviewComponent\(comp\)"\s+v-bind="previewComponentProps\(comp, 'canvas'\)"\s*\/>/);
assert.ok(
  rendererSource.indexOf('<DashboardCanvasBackground') < rendererSource.indexOf('v-for="comp in components"'),
  '背景层必须位于所有数据组件之前',
);
assert.doesNotMatch(rendererSource, /previewDashboard|getDashboardConfig|fetch\(|apiPost|apiGet/);

assert.match(marketSource, /DASHBOARD_TEMPLATE_CATALOG|listDashboardTemplates/);
assert.match(marketSource, /computed\(/, '模板筛选必须完全在本地计算');
assert.match(marketSource, /v-model:value="searchKeyword"/);
assert.match(marketSource, /v-model:value="industryFilter"/);
assert.match(marketSource, /v-model:value="styleFilter"/);
assert.match(marketSource, /v-model:value="formFilter"/);
assert.match(marketSource, /商务管理/);
assert.match(marketSource, /活力电商/);
assert.doesNotMatch(marketSource, /沉浸深色/);
assert.match(marketSource, /重置筛选/);
assert.match(marketSource, /重试/);
assert.match(marketSource, /route\.query\.template/);
assert.doesNotMatch(marketSource, /@\/services|\/api\//);
assert.match(marketSource, /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
assert.match(marketSource, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
assert.match(marketSource, /grid-template-columns:\s*minmax\(0,\s*1fr\)/);

assert.match(cardSource, /aspect-ratio:\s*16\s*\/\s*9/);
assert.match(cardSource, /border-radius:\s*6px/);
assert.match(cardSource, /industryLabel/);
assert.match(cardSource, /styleLabel/);
assert.match(cardSource, /商务管理/);
assert.match(cardSource, /活力电商/);
assert.match(cardSource, /business-management/);
assert.match(cardSource, /vibrant-commerce/);
assert.doesNotMatch(cardSource, /沉浸深色/);
assert.match(cardSource, /template\.pages\.length/);
assert.match(cardSource, /template\.components\.length/);
assert.match(cardSource, /EyeOutlined/);
assert.match(cardSource, /PlusSquareOutlined|AppstoreAddOutlined/);
assert.match(cardSource, /a-tooltip/);
assert.match(cardSource, /:focus-visible/);

assert.equal(cssProperty(cardSource, '.template-card__heading h3', 'font-size'), '16px');
assert.equal(cssProperty(cardSource, '.template-card__body > p', 'font-size'), '14px');
assert.equal(cssProperty(cardSource, '.template-card__metadata dt', 'font-size'), '12px');
assert.equal(cssProperty(cardSource, '.template-card__metadata dd', 'font-size'), '12px');
for (const selector of [
  '.template-card__heading h3',
  '.template-card__body > p',
  '.template-card__metadata dt',
  '.template-card__metadata dd',
]) {
  const color = cssProperty(cardSource, selector, 'color');
  assert.match(color, /^#[0-9a-f]{6}$/i, `${selector} 必须使用可计算的十六进制文字色`);
  assert.ok(contrastRatio(color, '#ffffff') >= 4.5, `${selector} 对比度必须达到 4.5:1`);
}

assert.match(templatePreviewSource, /instantiateDashboardTemplatePreview/);
assert.match(templatePreviewSource, /applyTemplatePreviewFilters/);
assert.match(templatePreviewSource, /affectedRuntimeComponentIds/);
assert.match(templatePreviewSource, /DashboardCanvasRenderer/);
assert.doesNotMatch(templatePreviewSource, /<img\b/);
assert.match(templatePreviewSource, /page-tabs|preview-page-tabs/);
assert.match(templatePreviewSource, /switchToPreviousPage/);
assert.match(templatePreviewSource, /switchToNextPage/);
assert.match(templatePreviewSource, /scaleMode/);
assert.match(templatePreviewSource, /fitScale/);
assert.match(templatePreviewSource, /\{ label: '原始比例', value: 'original' \}/);
assert.match(templatePreviewSource, /template-preview__viewport--original/);
assert.match(templatePreviewSource, /overflow:\s*auto/);
assert.match(templatePreviewSource, /dashboard-template-preview-modal \.ant-modal-content[\s\S]*?overflow:\s*hidden/);
assert.match(templatePreviewSource, /closePreview/);
assert.match(templatePreviewSource, /使用模板/);
assert.match(templatePreviewSource, /baseFixture/);
assert.match(templatePreviewSource, /componentIds/);
assert.match(templatePreviewSource, /store\.dashboardId\s*=\s*["']{2}/);
assert.match(templatePreviewSource, /storeSnapshot/);
assert.doesNotMatch(templatePreviewSource, /previewDashboard|saveDashboardConfig|getDashboardConfig|\/api\//);

assertPreviewOnlyGuard(chartSource, 'fetchData', 'const queryFingerprint', ["'/api/admin/analysis-tables/", 'engine.query']);
assertPreviewOnlyGuard(metricSource, 'fetchMetric', 'const queryFingerprint', ['engine.query']);
assertPreviewOnlyGuard(filterSource, 'loadRemoteOptions', 'function onFilterChange', ['await loader']);
assert.match(
  chartSource,
  /return\s+chartResult\.value\?\.fieldDisplayNames\?\.\[key\][\s\S]*?\|\|\s*key/,
  '模板表格必须优先显示 ChartDataResult 的业务字段名',
);
assert.match(chartSource, /configuredTableFields/);
assert.match(chartSource, /tableFieldDisplayName/);
assert.match(chartSource, /existingDimension/);

assert.match(visualCheckSource, /process\.env\.BI_VISUAL_USERNAME/);
assert.match(visualCheckSource, /process\.env\.BI_VISUAL_PASSWORD/);
assert.doesNotMatch(visualCheckSource, /BI_VISUAL_USERNAME\s*\|\|/);
assert.doesNotMatch(visualCheckSource, /BI_VISUAL_PASSWORD\s*\|\|/);
assert.match(visualCheckSource, /columnCount/);
assert.match(visualCheckSource, /contrastRatio/);
assert.match(visualCheckSource, /fontSize/);
assert.match(visualCheckSource, /data-scale-mode/);
assert.match(visualCheckSource, /原始比例/);
assert.match(visualCheckSource, /scrollWidth/);

for (const stepTitle of ['目标', '分析表', '字段映射', '校验', '应用摘要']) {
  assert.match(applyWizardSource, new RegExp(stepTitle), `映射向导缺少“${stepTitle}”阶段`);
}
assert.match(applyWizardSource, /applyMode/);
assert.match(applyWizardSource, /create/);
assert.match(applyWizardSource, /replace/);
assert.match(applyWizardSource, /targetDashboard/);
assert.match(applyWizardSource, /template\?\.analysisSlots|props\.template\?\.analysisSlots/);
assert.match(applyWizardSource, /listTemplateAnalysisTables/);
assert.match(applyWizardSource, /getAnalysisFields/);
assert.match(applyWizardSource, /suggestTemplateFieldMapping|rankTemplateFieldCandidates/);
assert.match(applyWizardSource, /confidenceLabel/);
assert.match(applyWizardSource, /field\.type|字段类型/);
assert.match(applyWizardSource, /roleError/);
assert.match(applyWizardSource, /:disabled="!canApply"/);
assert.match(applyWizardSource, /Ratio 分子/);
assert.match(applyWizardSource, /Ratio 分母/);
assert.match(applyWizardSource, /仪表盘当前值/);
assert.match(applyWizardSource, /仪表盘目标值/);
assert.match(applyWizardSource, /removedOptionalComponents/);
assert.match(applyWizardSource, /validateDashboardTemplateMapping/);

assert.match(
  dashboardServiceSource,
  /export async function listTemplateAnalysisTables\(\)[\s\S]*?get<\{\s*list:\s*Array<\{\s*id:\s*string;\s*tableCode:\s*string;\s*tableName:\s*string;\s*datasetId\?:\s*string\s*\}>\s*\}>\(['"]\/api\/admin\/analysis-tables\?pageNo=1&pageSize=100['"]\)/,
);

assert.match(dashboardsViewSource, /我的看板/);
assert.match(dashboardsViewSource, /模板市场/);
assert.match(dashboardsViewSource, /route\.query\.view/);
assert.match(dashboardsViewSource, /['"]mine['"]/);
assert.match(dashboardsViewSource, /router\.push\(\{[\s\S]*?query:\s*\{\s*\.\.\.route\.query/);
for (const preservedFeature of ['PageHeader', 'a-table', 'a-input-search', '新建看板', '编辑', '预览', '主题设置', '复制', '删除']) {
  assert.match(dashboardsViewSource, new RegExp(preservedFeature), `看板列表必须保留 ${preservedFeature}`);
}
assert.match(dashboardsViewSource, /DashboardTemplateMarket/);
assert.match(dashboardsViewSource, /DashboardTemplateApplyWizard/);
assert.match(dashboardsViewSource, /handleUseTemplate/);
assert.match(dashboardsViewSource, /applyTemplateToNewDashboard/);
assert.match(dashboardsViewSource, /replaceDashboardWithTemplate/);
assert.match(dashboardsViewSource, /EllipsisOutlined/);
assert.match(dashboardsViewSource, /a-tooltip/);
assert.match(dashboardsViewSource, /应用模板/);
assert.match(dashboardsViewSource, /mode=['"]replace['"]|wizardMode(?:\.value)?\s*=\s*['"]replace['"]/);
assert.match(dashboardsViewSource, /snapshotVersionId/);
assert.match(dashboardsViewSource, /undoTemplateApplication/);
assert.match(dashboardsViewSource, /看板配置已被其他操作修改/);
assert.match(dashboardsViewSource, /字段映射未通过/);
assert.match(dashboardsViewSource, /模板应用失败/);

console.log('dashboard template market experience tests passed');
