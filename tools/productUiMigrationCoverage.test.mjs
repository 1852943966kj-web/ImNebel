import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function readRequired(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} 必须存在：${error.message}`);
  }
}

const forbiddenLegacyPattern = /#001529|No data|No Data|&#9670;|[◆◇]/u;

const adminStyles = await readRequired('apps/admin/src/style.css');
assert.match(
  adminStyles,
  /@media\s*\(max-width:\s*720px\)[\s\S]*?\.product-table\s+\.ant-table-content\s*>\s*table\s*\{[\s\S]*?min-width:\s*720px/,
  '移动端 product-table 的内部表格必须保留可读宽度，再由共享容器提供横向滚动',
);

const productionPages = [
  'apps/admin/src/views/WorkspaceView.vue',
  'apps/admin/src/views/data-center/DataCenterHubView.vue',
  'apps/admin/src/views/data-center/DataSourcesView.vue',
  'apps/admin/src/views/data-center/DatasetsView.vue',
  'apps/admin/src/views/data-center/DatasetDetailView.vue',
  'apps/admin/src/views/data-center/FieldsView.vue',
  'apps/admin/src/views/data-center/ComputedFieldsView.vue',
  'apps/admin/src/views/analysis/AnalysisTablesView.vue',
  'apps/admin/src/views/dashboard-center/DashboardsView.vue',
  'apps/admin/src/views/publish-center/PublishDashboardsView.vue',
  'apps/admin/src/views/publish-center/PublishDashboardDetailView.vue',
];

const managementPages = [
  'apps/admin/src/views/org/DepartmentsView.vue',
  'apps/admin/src/views/org/UsersView.vue',
  'apps/admin/src/views/org/RolesView.vue',
  'apps/admin/src/views/org/UserOwnerRelationsView.vue',
  'apps/admin/src/views/org/AdminLevelsView.vue',
  'apps/admin/src/views/permission/PermissionFunctionsView.vue',
  'apps/admin/src/views/permission/DashboardAccessView.vue',
  'apps/admin/src/views/permission/DataRulesView.vue',
  'apps/admin/src/views/permission/FieldRulesView.vue',
  'apps/admin/src/views/permission/PermissionPreviewView.vue',
  'apps/admin/src/views/audit/AuditOverviewView.vue',
];

for (const path of [...productionPages, ...managementPages]) {
  const source = await readRequired(path);
  assert.ok(source.includes('PageHeader'), `${path} 必须使用统一 PageHeader`);
  assert.ok(source.includes('PageStatePanel'), `${path} 必须使用统一 PageStatePanel`);
  assert.ok(source.includes('resolvePageState'), `${path} 必须使用统一页面状态决策`);
  assert.ok(source.includes('var(--product-'), `${path} 必须直接消费产品语义 token`);
  assert.ok(!forbiddenLegacyPattern.test(source), `${path} 不得恢复旧顶栏、英文空态或字符图形`);
}

const tablePages = [
  'apps/admin/src/views/data-center/DataSourcesView.vue',
  'apps/admin/src/views/data-center/DatasetsView.vue',
  'apps/admin/src/views/data-center/DatasetDetailView.vue',
  'apps/admin/src/views/data-center/FieldsView.vue',
  'apps/admin/src/views/data-center/ComputedFieldsView.vue',
  'apps/admin/src/views/analysis/AnalysisTablesView.vue',
  'apps/admin/src/views/dashboard-center/DashboardsView.vue',
  'apps/admin/src/views/publish-center/PublishDashboardsView.vue',
  'apps/admin/src/views/publish-center/PublishDashboardDetailView.vue',
  ...managementPages,
];

for (const path of tablePages) {
  const source = await readRequired(path);
  if (!source.includes('<a-table')) continue;
  assert.ok(source.includes('product-table'), `${path} 的业务表格必须使用统一 product-table 密度`);
}

const filterPages = [
  'apps/admin/src/views/data-center/DataSourcesView.vue',
  'apps/admin/src/views/data-center/DatasetsView.vue',
  'apps/admin/src/views/analysis/AnalysisTablesView.vue',
  'apps/admin/src/views/dashboard-center/DashboardsView.vue',
  'apps/admin/src/views/publish-center/PublishDashboardsView.vue',
  'apps/admin/src/views/org/UsersView.vue',
  'apps/admin/src/views/permission/PermissionFunctionsView.vue',
  'apps/admin/src/views/permission/DashboardAccessView.vue',
  'apps/admin/src/views/permission/DataRulesView.vue',
  'apps/admin/src/views/permission/FieldRulesView.vue',
  'apps/admin/src/views/permission/PermissionPreviewView.vue',
  'apps/admin/src/views/audit/AuditOverviewView.vue',
];

for (const path of filterPages) {
  const source = await readRequired(path);
  assert.ok(source.includes('product-filter-bar'), `${path} 的筛选控件必须进入统一 product-filter-bar`);
}

const usersPage = await readRequired('apps/admin/src/views/org/UsersView.vue');
assert.match(
  usersPage,
  /title:\s*['"]登录账号['"][\s\S]*dataIndex:\s*['"]userCode['"]/,
  '用户管理必须展示登录账号列',
);
assert.match(
  usersPage,
  /title:\s*['"]密码['"][\s\S]*key:\s*['"]password['"]/,
  '用户管理必须展示密码列',
);
assert.match(
  usersPage,
  /record\.testPassword\s*\|\|\s*record\.initialPassword/,
  '用户管理必须明文展示接口返回的测试密码或初始密码',
);
assert.doesNotMatch(usersPage, /不可查看，可重置|初始凭据不在此页展示/, '用户管理不得再提示密码被隐藏');

const portalPages = [
  'apps/portal/src/views/portal/PortalHomeView.vue',
  'apps/portal/src/views/portal/FavoritesView.vue',
  'apps/portal/src/views/portal/RecentView.vue',
];

for (const path of portalPages) {
  const source = await readRequired(path);
  assert.ok(source.includes('ProductPageHeader'), `${path} 必须使用共享 ProductPageHeader`);
  assert.ok(source.includes('PageStatePanel'), `${path} 必须使用共享 PageStatePanel`);
  assert.ok(source.includes('<router-link'), `${path} 的看板导航必须是真实链接`);
  assert.ok(source.includes('var(--product-'), `${path} 必须消费共享产品 token`);
  assert.ok(!/@click\s*=\s*["'][^"']*(?:goToDashboard|router\.push)/.test(source), `${path} 不得只靠 click 导航`);
  assert.ok(!forbiddenLegacyPattern.test(source), `${path} 不得出现旧空态或字符图形`);
}

const portalHome = await readRequired('apps/portal/src/views/portal/PortalHomeView.vue');
assert.ok(portalHome.includes('portal-dashboard-card'), '门户目录必须使用统一看板卡结构');
const favorites = await readRequired('apps/portal/src/views/portal/FavoritesView.vue');
assert.match(
  favorites,
  /<router-link[\s\S]*?<\/router-link>[\s\S]*?<a-button[\s\S]*?取消收藏/,
  '收藏卡的链接与取消收藏命令必须是两个独立交互目标',
);
const recent = await readRequired('apps/portal/src/views/portal/RecentView.vue');
assert.ok(recent.includes('portal-dashboard-list'), '最近查看必须使用统一看板列表结构');

const pageStatePanel = await readRequired('apps/shared/components/PageStatePanel.vue');
const pageStateStyle = pageStatePanel.match(/<style[^>]*>([\s\S]*?)<\/style>/i)?.[1] || '';
assert.ok(!/#|rgba?\(|hsla?\(/i.test(pageStateStyle), '共享页面状态不得保留局部颜色字面量');
for (const token of ['--product-text-primary', '--product-text-secondary']) {
  assert.ok(pageStatePanel.includes(token), `共享页面状态必须使用 ${token}`);
}

const adminStyle = await readRequired('apps/admin/src/style.css');
for (const utility of ['.product-filter-bar', '.product-table']) {
  assert.ok(adminStyle.includes(utility), `Admin 全局样式必须提供 ${utility}`);
}

console.log(`product UI migration coverage passed: ${productionPages.length + managementPages.length + portalPages.length} pages`);
