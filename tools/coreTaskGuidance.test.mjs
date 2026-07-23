import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function readRequired(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} 必须存在：${error.message}`);
  }
}

function requireIncludes(source, path, snippets) {
  for (const snippet of snippets) {
    assert.ok(
      source.includes(snippet),
      `${path} 必须包含「${snippet}」`,
    );
  }
}

const backendService = await readRequired('apps/backend/src/modules/workspace/workspace.service.ts');
requireIncludes(backendService, 'apps/backend/src/modules/workspace/workspace.service.ts', [
  'WorkspaceSummary',
  'recentWork',
  'dataAlerts',
  'pendingPublish',
  'quickActions',
  '/analysis/tables/',
  '/dashboard-center/dashboards/',
  '/publish-center/dashboards/',
]);

const backendController = await readRequired('apps/backend/src/modules/workspace/workspace.controller.ts');
requireIncludes(backendController, 'apps/backend/src/modules/workspace/workspace.controller.ts', [
  "@Controller('api/admin/workspace')",
  "@Get('summary')",
  'getSummary',
]);

const appModule = await readRequired('apps/backend/src/app.module.ts');
requireIncludes(appModule, 'apps/backend/src/app.module.ts', [
  'WorkspaceModule',
]);

const workspaceApi = await readRequired('apps/admin/src/services/workspace.ts');
requireIncludes(workspaceApi, 'apps/admin/src/services/workspace.ts', [
  'WorkspaceSummary',
  'recentWork',
  'dataAlerts',
  'pendingPublish',
  'quickActions',
  '/api/admin/workspace/summary',
]);

const workspaceView = await readRequired('apps/admin/src/views/WorkspaceView.vue');
requireIncludes(workspaceView, 'apps/admin/src/views/WorkspaceView.vue', [
  'getWorkspaceSummary',
  'PageStatePanel',
  '继续上次工作',
  '最近项目',
  '数据同步异常',
  '待发布内容',
  '接入数据源',
  '创建分析表',
  '新建看板',
]);
assert.ok(
  !workspaceView.includes('欢迎使用三青漆BI管理平台'),
  'WorkspaceView 不应继续停留在欢迎卡片',
);

const dataCenterHub = await readRequired('apps/admin/src/views/data-center/DataCenterHubView.vue');
requireIncludes(dataCenterHub, 'apps/admin/src/views/data-center/DataCenterHubView.vue', [
  'productionSteps',
  '数据接入',
  '数据集/字段',
  '分析表',
  '看板',
  '发布',
  '创建分析表',
  "router.push('/analysis/tables')",
  "router.push('/dashboard-center/dashboards')",
  "router.push('/publish-center/dashboards')",
]);

const dashboardsView = await readRequired('apps/admin/src/views/dashboard-center/DashboardsView.vue');
requireIncludes(dashboardsView, 'apps/admin/src/views/dashboard-center/DashboardsView.vue', [
  ':title="dashboardPageTitle"',
  "activeView.value === 'market' ? '模板市场' : '看板'",
  '搜索看板名称/编码/描述',
  '新建看板',
  '请输入看板编码',
  '请输入看板名称',
]);
assert.ok(!dashboardsView.includes('PageHeader title="新建看板"'), '看板列表页标题不能继续叫“新建看板”');
assert.ok(!dashboardsView.includes('placeholder="搜索"'), '看板页不得继续使用泛化“搜索”占位');
assert.ok(!dashboardsView.includes('新增看板'), '看板主操作统一命名为“新建看板”');

const dataSourcesView = await readRequired('apps/admin/src/views/data-center/DataSourcesView.vue');
requireIncludes(dataSourcesView, 'apps/admin/src/views/data-center/DataSourcesView.vue', [
  '搜索数据源名称/编码/类型',
  '请输入数据源编码',
  '请输入数据源名称',
]);
assert.ok(!dataSourcesView.includes('placeholder="请输入"'), '数据源搜索占位不得继续使用“请输入”');

const router = await readRequired('apps/admin/src/router/index.ts');
requireIncludes(router, 'apps/admin/src/router/index.ts', [
  'title: "看板"',
  'title: "分析表"',
]);
assert.ok(!router.includes('title: "看板列表"'), '路由标题统一为“看板”');
assert.ok(!router.includes('title: "分析表管理"'), '路由标题统一为“分析表”');

const pageHeader = await readRequired('apps/admin/src/views/components/PageHeader.vue');
requireIncludes(pageHeader, 'apps/admin/src/views/components/PageHeader.vue', [
  '<slot name="actions"',
  'page-header__content',
  'page-header__actions',
]);

console.log('core task guidance contract passed');
