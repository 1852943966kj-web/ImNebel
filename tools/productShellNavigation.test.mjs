import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

async function readRequired(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} 必须存在：${error.message}`);
  }
}

const navigationSource = await readRequired('apps/shared/productNavigation.ts');
const compiledNavigation = ts.transpileModule(navigationSource, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const navigation = await import(
  `data:text/javascript;base64,${Buffer.from(compiledNavigation).toString('base64')}`
);

assert.deepEqual(navigation.productAreaDefaultPaths, {
  analysis: '/workspace',
  admin: '/org/departments',
  portal: '/dashboards',
});

assert.deepEqual(
  navigation.productAreaOptions.map(({ value, label }) => ({ value, label })),
  [
    { value: 'analysis', label: '分析工作' },
    { value: 'admin', label: '管理控制台' },
    { value: 'portal', label: '数据门户' },
  ],
  '顶栏场景顺序与命名必须稳定',
);

const analysisLabels = JSON.stringify(navigation.adminNavigationGroups.analysis);
for (const label of ['工作台', '数据中心', '分析中心', '看板中心', '发布中心']) {
  assert.ok(analysisLabels.includes(label), `分析工作导航必须包含「${label}」`);
}
const adminLabels = JSON.stringify(navigation.adminNavigationGroups.admin);
for (const label of ['组织与账号', '权限中心', '审计日志', '系统设置']) {
  assert.ok(adminLabels.includes(label), `管理控制台导航必须包含「${label}」`);
}
assert.ok(!analysisLabels.includes('权限中心'), '分析工作侧栏不得混入管理控制台菜单');
assert.ok(!adminLabels.includes('看板中心'), '管理控制台侧栏不得混入分析工作菜单');

assert.equal(
  navigation.normalizeProductAreaPath('analysis', '/dashboard-center/dashboards/42/editor?tab=data#canvas'),
  '/dashboard-center/dashboards/42/editor?tab=data#canvas',
  '同场景动态路由、查询和锚点必须保留',
);
assert.equal(
  navigation.normalizeProductAreaPath('analysis', '/permission/functions'),
  '/workspace',
  '跨场景旧路由必须回退到场景默认页',
);
assert.equal(
  navigation.normalizeProductAreaPath('admin', 'https://evil.example/org/users'),
  '/org/departments',
  '外部地址不得进入场景记忆',
);
assert.equal(
  navigation.normalizeProductAreaPath('portal', '//evil.example/dashboards'),
  '/dashboards',
  '协议相对地址不得进入门户记忆',
);

assert.equal(
  navigation.navigationToggleLabel({ isMobile: true, mobileMenuOpen: false, collapsed: false }),
  '展开导航',
  '移动端侧栏关闭时必须提示展开导航',
);
assert.equal(
  navigation.navigationToggleLabel({ isMobile: true, mobileMenuOpen: true, collapsed: false }),
  '关闭导航',
  '移动端侧栏打开时必须提示关闭导航',
);
assert.equal(
  navigation.navigationToggleLabel({ isMobile: false, mobileMenuOpen: false, collapsed: true }),
  '展开导航',
  '桌面折叠状态必须提示展开导航',
);

const values = new Map();
const storage = {
  getItem(key) { return values.get(key) ?? null; },
  setItem(key, value) { values.set(key, value); },
  removeItem(key) { values.delete(key); },
};
navigation.saveProductAreaRoute(storage, 'analysis', '/analysis/tables?owner=me');
assert.equal(
  navigation.readProductAreaRoute(storage, 'analysis'),
  '/analysis/tables?owner=me',
  '场景最后路由必须可恢复',
);

navigation.storeFocusReturnContext(storage, {
  productArea: 'analysis',
  path: '/dashboard-center/dashboards?status=draft',
  scrollX: 0,
  scrollY: 428,
});
assert.deepEqual(
  navigation.consumeFocusReturnContext(storage, 'analysis', '/dashboard-center/dashboards'),
  {
    productArea: 'analysis',
    path: '/dashboard-center/dashboards?status=draft',
    scrollX: 0,
    scrollY: 428,
  },
  '退出专注模式必须恢复来源场景、路由和滚动位置',
);
assert.equal(
  navigation.consumeFocusReturnContext(storage, 'analysis', '/dashboard-center/dashboards').path,
  '/dashboard-center/dashboards',
  '专注模式返回上下文只能消费一次',
);

const adminRouter = await readRequired('apps/admin/src/router/index.ts');
for (const routeName of ['Workspace', 'DataCenterHub', 'AnalysisTables', 'Dashboards', 'PublishDashboards']) {
  assert.match(
    adminRouter,
    new RegExp(`name: ["']${routeName}["'][\\s\\S]{0,220}productArea: ["']analysis["']`),
    `${routeName} 必须声明 analysis 场景`,
  );
}
for (const routeName of ['Departments', 'PermissionFunctions', 'AuditOverview', 'AiProviderConfigs']) {
  assert.match(
    adminRouter,
    new RegExp(`name: ["']${routeName}["'][\\s\\S]{0,260}productArea: ["']admin["']`),
    `${routeName} 必须声明 admin 场景`,
  );
}
for (const routeName of ['DashboardEditor', 'AnalysisTableEditor']) {
  assert.match(
    adminRouter,
    new RegExp(`name: ["']${routeName}["'][\\s\\S]{0,260}focusMode: true`),
    `${routeName} 必须声明专注模式`,
  );
}

const adminApp = await readRequired('apps/admin/src/App.vue');
for (const snippet of [
  'adminNavigationGroups',
  'productAreaOptions',
  'currentNavigation',
  'isFocusMode',
  'storeFocusReturnContext',
  'VITE_PORTAL_BASE_URL',
  '<ProductBrand',
  '<a-segmented',
  'QuestionCircleOutlined',
]) {
  assert.ok(adminApp.includes(snippet), `Admin 壳层必须包含 ${snippet}`);
}
assert.ok(!adminApp.includes('localhost:5174'), '跨应用跳转不得硬编码门户开发端口');
assert.match(adminApp, /<router-view\s+v-if="isFocusMode"/, '专注模式必须绕过常规顶栏和侧栏');

for (const editorPath of [
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
  'apps/admin/src/views/analysis/AnalysisTableEditorView.vue',
]) {
  const editor = await readRequired(editorPath);
  assert.ok(editor.includes('consumeFocusReturnContext'), `${editorPath} 必须恢复专注模式来源`);
  assert.ok(editor.includes('window.scrollTo'), `${editorPath} 必须恢复来源滚动位置`);
}

const dashboardEditor = await readRequired('apps/admin/src/views/dashboard-center/DashboardEditorView.vue');
assert.ok(
  dashboardEditor.includes('secondary-action-label="返回看板"'),
  '看板编辑器加载失败时必须保留退出专注模式的返回动作',
);
const pageStatePanel = await readRequired('apps/shared/components/PageStatePanel.vue');
assert.ok(
  pageStatePanel.includes("$emit('secondaryAction')"),
  '共享错误状态必须支持可选次操作，避免专注模式形成退出死路',
);

console.log('product shell navigation contract passed');
