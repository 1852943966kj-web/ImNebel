import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [
  auditServiceSource,
  auditWriterSource,
  auditModuleSource,
  authServiceSource,
  authModuleSource,
  permissionServiceSource,
  permissionModuleSource,
  publishServiceSource,
  publishModuleSource,
  dataServiceSource,
  dataModuleSource,
  auditApiSource,
  auditOverviewSource,
  routerSource,
  appSource,
  productNavigationSource,
] = await Promise.all([
  readFile('apps/backend/src/modules/audit/audit.service.ts', 'utf8'),
  readFile('apps/backend/src/modules/audit/audit-writer.service.ts', 'utf8'),
  readFile('apps/backend/src/modules/audit/audit.module.ts', 'utf8'),
  readFile('apps/backend/src/modules/auth/auth.service.ts', 'utf8'),
  readFile('apps/backend/src/modules/auth/auth.module.ts', 'utf8'),
  readFile('apps/backend/src/modules/permission/permission.service.ts', 'utf8'),
  readFile('apps/backend/src/modules/permission/permission.module.ts', 'utf8'),
  readFile('apps/backend/src/modules/publish/publish.service.ts', 'utf8'),
  readFile('apps/backend/src/modules/publish/publish.module.ts', 'utf8'),
  readFile('apps/backend/src/modules/data/data.service.ts', 'utf8'),
  readFile('apps/backend/src/modules/data/data.module.ts', 'utf8'),
  readFile('apps/admin/src/services/audit.ts', 'utf8'),
  readFile('apps/admin/src/views/audit/AuditOverviewView.vue', 'utf8'),
  readFile('apps/admin/src/router/index.ts', 'utf8'),
  readFile('apps/admin/src/App.vue', 'utf8'),
  readFile('apps/shared/productNavigation.ts', 'utf8'),
]);

assert.match(auditWriterSource, /export class AuditWriterService/, '必须存在唯一 AuditWriterService');
assert.match(auditWriterSource, /writeOperation/, 'writer 必须写操作日志');
assert.match(auditWriterSource, /writePermissionChange/, 'writer 必须写权限日志');
assert.match(auditWriterSource, /writePublish/, 'writer 必须写发布日志');
assert.match(auditWriterSource, /writeDataSync/, 'writer 必须写同步日志');
assert.match(auditWriterSource, /\[REDACTED\]/, 'writer 必须确定性脱敏敏感字段');
assert.match(auditModuleSource, /providers:\s*\[[^\]]*AuditService[^\]]*AuditWriterService[^\]]*\]/s, 'AuditModule 必须注册 writer');
assert.match(auditModuleSource, /exports:\s*\[[^\]]*AuditService[^\]]*AuditWriterService[^\]]*\]/s, 'AuditModule 必须导出 writer');

for (const [label, source] of [
  ['AuthService', authServiceSource],
  ['PermissionService', permissionServiceSource],
  ['PublishService', publishServiceSource],
  ['DataService', dataServiceSource],
]) {
  assert.match(source, /AuditWriterService/, `${label} 必须注入 AuditWriterService`);
}

assert.match(authServiceSource, /writeOperation\(/, '登录成功必须通过 writer 写操作审计');
assert.match(permissionServiceSource, /writePermissionChange\(/, '权限变更必须通过 writer 写权限审计');
assert.match(publishServiceSource, /writePublish\(/, '发布、重发、下线必须通过 writer 写发布审计');
assert.match(dataServiceSource, /writeDataSync\(/, '同步成功/失败必须通过 writer 写同步审计');
assert.match(dataServiceSource, /writeOperation\(/, '数据源操作必须通过 writer 写操作审计');

for (const [label, source] of [
  ['AuthModule', authModuleSource],
  ['PermissionModule', permissionModuleSource],
  ['PublishModule', publishModuleSource],
  ['DataModule', dataModuleSource],
]) {
  assert.match(source, /AuditModule/, `${label} 必须导入 AuditModule`);
}

assert.doesNotMatch(auditApiSource, /startDate|endDate|operationType/, '前端审计 API 不得继续发送 startDate/endDate/operationType');
for (const endpoint of ['listOperationLogs', 'listPermissionChangeLogs', 'listPublishLogs', 'listDataSyncLogs']) {
  assert.match(auditApiSource, new RegExp(`export async function ${endpoint}`), `前端审计 API 必须提供 ${endpoint}`);
}
assert.match(auditApiSource, /startTime/, '前端审计 API 必须发送 startTime');
assert.match(auditApiSource, /endTime/, '前端审计 API 必须发送 endTime');
assert.match(auditApiSource, /actionType/, '前端审计 API 必须发送 actionType');
assert.match(auditApiSource, /requestId/, '前端审计 API 必须发送 requestId');

assert.match(auditOverviewSource, /listPermissionChangeLogs/, '审计总览权限页签必须使用统一前端服务');
assert.match(auditOverviewSource, /listPublishLogs/, '审计总览发布页签必须使用统一前端服务');
assert.match(auditOverviewSource, /listDataSyncLogs/, '审计总览同步页签必须使用统一前端服务');
assert.match(auditOverviewSource, /moduleName/, '审计页必须展示模块中文名');
assert.match(auditOverviewSource, /actionName/, '审计页必须展示动作中文名');
assert.match(auditOverviewSource, /targetName/, '审计页必须展示目标业务名');
assert.match(auditOverviewSource, /sourceIp/, '审计页必须展示来源 IP');
assert.match(auditOverviewSource, /requestId/, '审计页必须展示 requestId');
assert.match(auditOverviewSource, /placeholder="请求 ID"/, '审计页必须提供 requestId 筛选');
assert.equal((auditOverviewSource.match(/product-filter-bar/g) || []).length, 1, '审计页必须只有一个共享筛选栏');
assert.match(auditOverviewSource, /function sharedAuditFilters/, '四类日志必须复用同一筛选参数');

assert.match(routerSource, /redirect:\s*\{\s*path:\s*["']\/audit\/overview["']/s, '旧 /audit/operations 必须重定向到审计总览');
assert.match(routerSource, /query:\s*\{\s*tab:\s*["']operations["']\s*\}/s, '旧 /audit/operations 必须打开操作日志页签');
assert.doesNotMatch(routerSource, /import\(["']\.\.\/views\/audit\/AuditOperationsView\.vue["']\)/, '路由不得再加载重复操作日志页');
assert.match(appSource, /adminNavigationGroups/, '侧栏必须使用共享产品导航');
assert.match(productNavigationSource, /\/audit\/overview/, '共享侧栏导航必须只保留审计总览入口');
assert.doesNotMatch(productNavigationSource, /\/audit\/operations/, '共享侧栏导航不得保留重复操作日志入口');

console.log('audit experience tests passed');
