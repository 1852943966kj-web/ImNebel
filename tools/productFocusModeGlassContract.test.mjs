import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function readRequired(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} 必须存在：${error.message}`);
  }
}

const [routerSource, analysisEditorSource, dashboardEditorSource, appSource] = await Promise.all([
  readRequired('apps/admin/src/router/index.ts'),
  readRequired('apps/admin/src/views/analysis/AnalysisTableEditorView.vue'),
  readRequired('apps/admin/src/views/dashboard-center/DashboardEditorView.vue'),
  readRequired('apps/admin/src/App.vue'),
]);

assert.match(
  routerSource,
  /name:\s*["']AnalysisTableEditor["'][\s\S]*?focusMode:\s*true/,
  '分析表编辑器必须继续声明为 focus mode 路由',
);

assert.doesNotMatch(
  analysisEditorSource,
  /class="[^"]*product-glass-(?:shell|header|panel)/,
  '分析表编辑器 focus route 内部必须回到白色编辑器工作台，不能继续挂载玻璃语义类',
);

assert.doesNotMatch(
  dashboardEditorSource,
  /class="[^"]*product-glass-(?:shell|header|panel)/,
  '看板编辑器 focus route 内部必须回到白色编辑器工作台，不能继续挂载玻璃语义类',
);

for (const token of [
  '--analysis-editor-page-background',
  '--analysis-editor-panel-background',
  '--analysis-editor-control-background',
  '--analysis-editor-border',
  '--analysis-editor-inner-border',
  '--analysis-editor-text-primary',
  '--analysis-editor-text-muted',
  '--product-color-primary',
]) {
  assert.ok(analysisEditorSource.includes(token), `分析表编辑器必须声明或消费白色编辑器 token：${token}`);
}

const whiteOverride = analysisEditorSource.slice(analysisEditorSource.indexOf('/* White editor workspace shell */'));
assert.ok(whiteOverride.length > 0, '分析表编辑器必须提供 focus mode 白色工作台覆盖段');
for (const selector of [
  '.analysis-editor',
  '.editor-topbar',
  '.editor-left-panel',
  '.editor-center-chart',
  '.editor-canvas',
  '.editor-right-panel',
  '.pipeline-step-active',
]) {
  assert.ok(whiteOverride.includes(selector), `focus mode 白色工作台覆盖段必须覆盖 ${selector}`);
}
assert.match(whiteOverride, /background:\s*var\(--analysis-editor-page-background\)/, '白色工作台覆盖段必须使用中性页面背景');
assert.doesNotMatch(whiteOverride, /backdrop-filter|product-glass-shadow-panel/i, '白色工作台覆盖段不能继续启用玻璃磨砂和玻璃投影');

const dashboardWhiteOverrideStart = dashboardEditorSource.indexOf('/* White dashboard editor workspace shell */');
const dashboardWhiteOverrideEnd = dashboardEditorSource.indexOf('/* End white dashboard editor workspace shell */');
const dashboardWhiteOverride = dashboardEditorSource.slice(dashboardWhiteOverrideStart, dashboardWhiteOverrideEnd);
assert.ok(dashboardWhiteOverride.length > 0, '看板编辑器必须提供 focus mode 白色工作台覆盖段');
for (const selector of [
  '.dashboard-editor',
  '.editor-toolbar',
  '.analysis-source-panel',
  '.editor-canvas',
  '.editor-right',
]) {
  assert.ok(dashboardWhiteOverride.includes(selector), `看板编辑器白色工作台覆盖段必须覆盖 ${selector}`);
}
assert.doesNotMatch(dashboardEditorSource, /product-glass-/, '看板编辑器源码不得复用主页玻璃变量，避免青绿色污染回流');
assert.match(dashboardWhiteOverride, /isolation:\s*isolate/, '看板编辑器必须隔离自身层叠上下文，避免外层背景透出');
assert.match(dashboardWhiteOverride, /background:\s*var\(--editor-page-background\)/, '看板编辑器根容器必须使用白色/灰白页面背景');
assert.doesNotMatch(dashboardWhiteOverride, /backdrop-filter:\s*blur|-webkit-backdrop-filter:\s*blur|box-shadow:\s*var\(--product-glass-shadow-panel\)|--product-glass-shadow-panel:\s*var\(/i, '看板编辑器白色工作台覆盖段不能启用主页玻璃磨砂或投影');

assert.match(appSource, /app-focus-view--editor/, 'focus route 必须暴露编辑器专用 class，便于隔离主页玻璃背景');
assert.match(appSource, /\.app-focus-view--editor\s*\{[\s\S]*?background:\s*#f5f7fb/, 'focus editor 外层必须用灰白底承接路由加载间隙，不能透出主页玻璃渐变');

console.log('product focus mode white editor contract passed');
