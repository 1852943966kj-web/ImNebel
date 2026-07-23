import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function read(path) {
  return readFile(path, 'utf8');
}

const [
  packageJson,
  adminApp,
  portalApp,
  adminMain,
  editor,
  editorCanvasComponent,
  editorStore,
  filterComponent,
  portalDashboard,
] = await Promise.all([
  read('package.json'),
  read('apps/admin/src/App.vue'),
  read('apps/portal/src/App.vue'),
  read('apps/admin/src/main.ts'),
  read('apps/admin/src/views/dashboard-center/DashboardEditorView.vue'),
  read('apps/admin/src/editor-components/canvas/EditorComponent.vue'),
  read('apps/admin/src/stores/dashboardEditor.ts'),
  read('apps/admin/src/editor-components/filter/Component.vue'),
  read('apps/portal/src/views/portal/PortalDashboardView.vue'),
]);

for (const [name, source] of [['Admin', adminApp], ['Portal', portalApp]]) {
  assert.match(source, /class="skip-link"/, `${name} 壳层必须提供跳到主要内容链接`);
  assert.match(source, /id="main-content"/, `${name} 壳层必须提供唯一主要内容目标`);
  assert.match(source, /\.skip-link:focus-visible/, `${name} 跳转链接必须只在键盘聚焦时清晰显示`);
}
assert.match(adminApp, /<nav[\s\S]*?class="product-navigation"/, '管理端侧栏必须使用语义导航');
assert.match(adminApp, /<router-link[\s\S]*?:aria-current=/, '管理端当前导航链接必须暴露 aria-current');
assert.match(adminMain, /installAntSelectAccessibilityRepair/, '管理端必须安装第三方 Select ARIA 修复适配器');
const selectAccessibilityRepair = await read('apps/admin/src/accessibility/antSelectAccessibility.ts');
assert.match(selectAccessibilityRepair, /aria-expanded/, 'Select 适配器必须持续输出 aria-expanded');
assert.match(selectAccessibilityRepair, /input\.removeAttribute\(attribute\)/, 'Select 适配器必须移除失效的 ARIA 引用');
assert.match(selectAccessibilityRepair, /removeBrokenReference\(input, 'aria-owns'\)/, 'Select 适配器必须检查 aria-owns');
assert.match(
  selectAccessibilityRepair,
  /removeBrokenReference\(input, 'aria-activedescendant'\)/,
  'Select 适配器必须检查活动选项引用',
);
const adminStyle = await read('apps/admin/src/style.css');
assert.match(adminStyle, /\.ant-tabs-tab-active \.ant-tabs-tab-btn[\s\S]*?var\(--product-color-primary\)/, '活动 Tab 必须使用高对比度产品主色');
assert.match(adminStyle, /\.ant-tag-green[\s\S]*?var\(--product-text-positive\)/, '绿色状态 Tag 必须使用高对比度正向文字色');
const workspace = await read('apps/admin/src/views/WorkspaceView.vue');
assert.match(
  workspace,
  /\.workspace-card :deep\(\.ant-list-item-meta-description\)[^{]*\{[^}]*var\(--product-text-secondary\)\s*!important/,
  '工作台列表说明必须覆盖 Ant 默认低对比度文字色',
);

assert.match(editor, /aria-label="看板编辑器"/, '编辑器根容器必须有中文可访问名称');
assert.match(editor, /\.dashboard-editor:focus-visible\s*\{[\s\S]*?outline:/, '编辑器根容器必须有可见焦点');
assert.doesNotMatch(editor, /outline:\s*none/, '编辑器不得移除焦点轮廓而不提供替代');
assert.doesNotMatch(editor, /transition:\s*all/, '编辑器交互不得使用 transition: all');

for (const label of [
  '查看图层',
  '打开联动管理',
  '撤销',
  '重做',
  '缩小画布',
  '放大画布',
]) {
  assert.ok(editor.includes(`aria-label="${label}"`), `编辑器纯图标按钮缺少中文名称：${label}`);
}

assert.doesNotMatch(editor, /键盘布局调整|keyboard-layout-controls/, '右侧属性面板不得继续暴露无用的键盘布局调整块');

assert.match(editorCanvasComponent, /tabindex="0"/, '画布组件必须进入键盘 Tab 顺序');
assert.match(editorCanvasComponent, /role="group"/, '画布组件必须以可聚焦分组承载内部交互控件');
assert.doesNotMatch(editorCanvasComponent, /role="button"/, '画布组件不得把内部图表按钮或筛选输入嵌套在按钮语义中');
assert.match(editorCanvasComponent, /:aria-label="componentAriaLabel"/, '画布组件必须使用业务名称作为可访问名称');
assert.match(editorCanvasComponent, /@keydown\.enter\.space\.prevent="selectComponent"/, '画布组件必须支持 Enter 和 Space 选择');
assert.match(editor, /aria-label="画布缩放百分比"/, '画布缩放数值输入必须有中文可访问名称');
assert.match(
  editor,
  /\.canvas-footer :deep\(\.ant-btn-dangerous\)[^{]*\{[^}]*var\(--product-color-danger\)/,
  '删除分页按钮必须使用满足正文对比度的危险色 token',
);
assert.match(
  filterComponent,
  /normalizeDashboardDateRangeValue/,
  '日期范围筛选器必须在向 RangePicker 传值前归一化旧看板默认值',
);

const permissionFiles = [
  'apps/admin/src/views/permission/PermissionFunctionsView.vue',
  'apps/admin/src/views/permission/DashboardAccessView.vue',
  'apps/admin/src/views/permission/DataRulesView.vue',
  'apps/admin/src/views/permission/FieldRulesView.vue',
  'apps/admin/src/views/permission/PermissionPreviewView.vue',
];
for (const path of permissionFiles) {
  const source = await read(path);
  assert.doesNotMatch(source, /v-model:visible=/, `${path} 必须使用当前 Modal open API`);
  assert.doesNotMatch(source, /placeholder="[^"]*ID[^"]*"/i, `${path} 不得让用户输入内部 ID`);
  assert.match(source, /option-filter-prop="label"|:label=/, `${path} 选择器必须按业务名称过滤和播报`);
}

for (const path of [
  'apps/portal/src/views/portal/PortalHomeView.vue',
  'apps/portal/src/views/portal/FavoritesView.vue',
  'apps/portal/src/views/portal/RecentView.vue',
]) {
  const source = await read(path);
  assert.match(source, /aria-hidden="true"/, `${path} 的装饰图标必须从链接或按钮名称中隐藏`);
}

const detailOrder = [
  portalDashboard.indexOf('portal-chart-focus-title'),
  portalDashboard.indexOf('portal-chart-detail-summary'),
  portalDashboard.indexOf('portal-chart-detail-filters'),
  portalDashboard.indexOf('portal-chart-focus-modal__table'),
];
assert.ok(detailOrder.every((position) => position >= 0), '图表明细必须包含标题、结论、筛选范围和数据表');
assert.deepEqual([...detailOrder].sort((a, b) => a - b), detailOrder, '图表明细读屏顺序必须为标题、结论、筛选范围、表格');
assert.match(portalDashboard, /focusTitleRef\.value\?\.focus\(\)/, '明细打开后必须聚焦标题');
assert.match(portalDashboard, /function focusChartTitleAfterOpen\(/, '明细必须在弹窗实际渲染后聚焦标题');
assert.match(portalDashboard, /requestAnimationFrame\(\(\) =>\s*requestAnimationFrame\(/, '标题聚焦必须晚于 Modal 内部焦点陷阱');
assert.match(portalDashboard, /restoreChartFocusTrigger/, '明细关闭后必须恢复触发按钮焦点');
assert.doesNotMatch(
  portalDashboard,
  /function openChartFocus\([^)]*\)\s*\{\s*if \(!readingPolicyFor\(comp\)\.allowFocus\) return;/,
  '已经渲染的明细按钮不得在激活时因重复策略计算而无响应',
);
assert.match(
  portalDashboard,
  /\.page-switcher :deep\(\.ant-btn-primary\)[^{]*\{[^}]*color:\s*var\(--portal-text-primary\)/,
  '门户当前分页按钮必须使用主题正文色保证文字对比度',
);

const rootPackage = JSON.parse(packageJson);
assert.ok(rootPackage.devDependencies?.['@axe-core/playwright'], '根工作区必须固定 axe Playwright 依赖');
assert.equal(
  rootPackage.scripts?.['check:product-ui-accessibility'],
  'node scripts/product_ui_accessibility_check.mjs',
  '必须提供稳定的产品 UI 可访问性门禁命令',
);
const axeRunner = await read('scripts/product_ui_accessibility_check.mjs');
assert.match(axeRunner, /axe-results\.json/, 'axe 门禁必须读取固定报告路径');
assert.match(axeRunner, /serious|critical/, 'axe 门禁必须拒绝 serious 和 critical violation');
assert.match(axeRunner, /chromium\.launch/, 'axe 运行器必须自行启动计划内 Playwright 浏览器');
assert.match(axeRunner, /new AxeBuilder\(\{ page \}\)/, 'axe 运行器必须实际分析每个页面');
assert.match(axeRunner, /writeFile\(/, 'axe 运行器必须写入固定 JSON 报告');
assert.match(axeRunner, /failedResponses/, 'axe 运行器必须记录页面扫描期间的本地失败响应');
assert.match(axeRunner, /PRODUCT_UI_ADMIN_USERNAME/, 'axe 运行器必须从环境读取临时管理端凭据');
assert.match(axeRunner, /PRODUCT_UI_PORTAL_USERNAME/, 'axe 运行器必须从环境读取临时门户凭据');
assert.match(axeRunner, /async function verifyPortalDetailFocus\(/, 'axe 运行器必须验证明细打开与关闭焦点');
assert.match(axeRunner, /async function verifyPermissionBusinessNames\(/, 'axe 运行器必须验证权限对象业务名称');
assert.match(axeRunner, /async function verifyZoomReflow\(/, 'axe 运行器必须验证 200% 等效重排');
assert.match(axeRunner, /admin-200-percent\.png/, 'axe 运行器必须保留管理端 200% 等效证据图');
assert.match(axeRunner, /portal-200-percent\.png/, 'axe 运行器必须保留门户端 200% 等效证据图');

console.log('product accessibility source contract passed');
