import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [
  schemaSource,
  schemaIndexSource,
  serviceSource,
  publishListSource,
  publishDetailSource,
  dashboardTypesSource,
  controllerSource,
] = await Promise.all([
  readFile('packages/schemas/src/dashboard-sync.ts', 'utf8'),
  readFile('packages/schemas/src/index.ts', 'utf8'),
  readFile('apps/admin/src/services/dashboardCenter.ts', 'utf8'),
  readFile('apps/admin/src/views/publish-center/PublishDashboardsView.vue', 'utf8'),
  readFile('apps/admin/src/views/publish-center/PublishDashboardDetailView.vue', 'utf8'),
  readFile('apps/admin/src/types/dashboard-center.ts', 'utf8'),
  readFile('apps/backend/src/modules/publish/publish.controller.ts', 'utf8'),
]);

assert.match(schemaSource, /export\s+type\s+DashboardPublishSummary\s*=/, 'schemas 必须定义唯一 DashboardPublishSummary 合同');
assert.match(schemaSource, /publishStatus:\s*'draft'\s*\|\s*'pending'\s*\|\s*'published'\s*\|\s*'offline'/, '发布状态必须使用小写 canonical status');
assert.match(schemaSource, /catalogSummary:\s*\{\s*id:\s*string\s*\|\s*null;\s*name:\s*string;\s*configured:\s*boolean\s*\}/s, '发布摘要必须包含目录配置摘要');
assert.match(schemaSource, /categorySummary:\s*\{\s*id:\s*string\s*\|\s*null;\s*name:\s*string;\s*configured:\s*boolean\s*\}/s, '发布摘要必须包含分类配置摘要');
assert.match(schemaSource, /audienceSummary:\s*\{\s*roleCount:\s*number;\s*departmentCount:\s*number;\s*userCount:\s*number\s*\}/s, '发布摘要必须包含受众数量');
assert.match(schemaSource, /blockingIssues:\s*Array<\{\s*code:\s*string;\s*message:\s*string\s*\}>/s, '发布摘要必须包含阻塞问题');
assert.match(schemaIndexSource, /export \* from ["']\.\/dashboard-sync\.js["']/, 'DashboardPublishSummary 必须通过 schemas index 导出');

assert.match(controllerSource, /@Get\(['"]api\/admin\/publish\/dashboards['"]\)/, '后端必须提供专用发布中心列表 API');
assert.match(controllerSource, /listDashboardPublishSummaries/, '专用发布中心列表 API 必须调用权威发布摘要方法');

assert.match(serviceSource, /listPublishDashboards/, '管理端服务必须提供 listPublishDashboards');
assert.match(serviceSource, /\/api\/admin\/publish\/dashboards\?/, 'listPublishDashboards 必须调用专用发布列表 API');
assert.doesNotMatch(
  publishListSource,
  /import\s*\{[^}]*listDashboards[^}]*\}\s*from\s*['"]@\/services\/dashboardCenter['"]/,
  '发布中心列表不得继续导入普通 listDashboards',
);
assert.match(publishListSource, /listPublishDashboards/, '发布中心列表必须调用 listPublishDashboards');
assert.match(publishListSource, /publishStatus/, '发布中心 UI 必须展示权威 publishStatus');
assert.doesNotMatch(publishListSource, /status\s*===\s*['"]PUBLISHED['"]/, '前端不得比较大写发布状态');
assert.doesNotMatch(publishListSource, /status\s*===\s*['"]PENDING['"]/, '前端不得比较大写发布状态');
assert.match(publishListSource, /audienceSummary/, '发布中心列表必须展示或使用受众摘要');
assert.match(publishListSource, /blockingIssues/, '发布中心列表必须展示或使用预检阻塞问题');
assert.match(publishListSource, /buildPublishConfirmTitle/, '快捷发布必须使用统一确认标题');
assert.match(publishListSource, /buildPublishConfirmDescription/, '快捷发布必须展示完整确认摘要');
assert.match(publishListSource, /catalogSummary\.name/, '快捷发布确认摘要必须展示目录名称');
assert.match(publishListSource, /categorySummary\.name/, '快捷发布确认摘要必须展示分类名称');
assert.match(publishListSource, /allowExport\s*\?\s*['"`]允许导出/, '快捷发布确认摘要必须展示导出设置');
assert.match(publishListSource, /inheritDataRule\s*\?\s*['"`]继承数据权限/, '快捷发布确认摘要必须展示数据权限设置');
assert.match(publishListSource, /生成新的发布版本/, '快捷发布确认摘要必须展示将生成的发布动作');
assert.match(publishListSource, /完成配置/, '未完成配置时快捷发布必须引导到配置页');

assert.match(dashboardTypesSource, /DashboardPublishSummary/, '管理端 dashboard-center 类型必须复用 DashboardPublishSummary');
assert.match(publishDetailSource, /getDashboardPublishConfig/, '发布详情必须继续消费发布配置来源');
assert.match(publishDetailSource, /buildDetailPublishConfirmTitle/, '详情发布必须使用统一确认标题');
assert.match(publishDetailSource, /buildDetailPublishConfirmDescription/, '详情发布必须展示完整确认摘要');
assert.match(publishDetailSource, /getSelectedOptionName\(catalogs\.value/, '详情发布确认摘要必须展示所选目录名称');
assert.match(publishDetailSource, /getSelectedOptionName\(categories\.value/, '详情发布确认摘要必须展示所选分类名称');
assert.match(publishDetailSource, /allowExport\s*\?\s*['"`]允许导出/, '详情发布确认摘要必须展示导出设置');
assert.match(publishDetailSource, /inheritDataRule\s*\?\s*['"`]继承数据权限/, '详情发布确认摘要必须展示数据权限设置');
assert.match(publishDetailSource, /生成新的发布版本/, '详情发布确认摘要必须展示将生成的发布动作');
assert.match(publishDetailSource, /optionLoadFailed\.value/, '详情发布必须在配置选项未加载时禁止发布');
assert.match(publishDetailSource, /hasConfiguredAudience/, '详情发布必须计算是否配置至少一个访问受众');
assert.match(publishDetailSource, /至少配置一个访问受众，否则门户不可见/, '详情发布必须向用户说明空受众会导致门户不可见');
assert.match(
  publishDetailSource,
  /detailPublishBlocked[\s\S]*!hasConfiguredAudience\.value/,
  '详情发布按钮必须在没有访问受众时禁用',
);

console.log('publish center experience tests passed');
