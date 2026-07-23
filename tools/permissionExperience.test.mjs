import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(path, 'utf8');
const [
  service,
  functionsView,
  dashboardAccessView,
  dataRulesView,
  fieldRulesView,
  previewView,
  router,
  navigation,
] = await Promise.all([
  read('apps/admin/src/services/permission.ts'),
  read('apps/admin/src/views/permission/PermissionFunctionsView.vue'),
  read('apps/admin/src/views/permission/DashboardAccessView.vue'),
  read('apps/admin/src/views/permission/DataRulesView.vue'),
  read('apps/admin/src/views/permission/FieldRulesView.vue'),
  read('apps/admin/src/views/permission/PermissionPreviewView.vue'),
  read('apps/admin/src/router/index.ts'),
  read('apps/shared/productNavigation.ts'),
]);

assert.match(service, /export type PermissionPreviewState\s*=/, '前端必须消费权限预览互斥状态合同');
for (const kind of ['unrestricted', 'restricted', 'denied', 'error']) {
  assert.match(service, new RegExp(`kind: '${kind}'`), `缺少 ${kind} 权限预览状态`);
}
assert.match(service, /export interface SubjectRef/, '权限对象读模型必须提供 SubjectRef');
assert.doesNotMatch(service, /\/api\/admin\/permission-preview/, '前端不得继续消费旧权限预览 API');

assert.match(functionsView, /:options="roleSelectOptions"/, '功能权限角色选择器必须使用 label/value 选项');
assert.match(dashboardAccessView, /record\.subject\.displayName/, '看板访问规则必须展示服务端业务名称');
assert.doesNotMatch(dashboardAccessView, /label="主体ID"/, '看板访问表单不得暴露主体 ID');
assert.match(fieldRulesView, /record\.subject\.displayName/, '字段权限规则必须展示服务端业务名称');
assert.doesNotMatch(fieldRulesView, /label="对象ID"/, '字段权限表单不得把内部 ID 作为可见标签');
assert.doesNotMatch(fieldRulesView, /请输入用户、部门或角色 ID/, '字段权限不得回退到手填内部 ID');

assert.doesNotMatch(dataRulesView, /previewRowPermission/, '行权限规则页不得保留重复预览实现');
assert.doesNotMatch(dataRulesView, /<a-card title="权限预览"/, '行权限规则页不得保留重复结果区');
assert.match(dataRulesView, /name: 'PermissionPreview'/, '规则行预览必须深链接到权威预览页');
assert.match(dataRulesView, /:options="analysisTableOptions"/, '分析表范围必须使用业务名称选择器');
assert.match(dataRulesView, /:options="dashboardSelectOptions"/, '看板范围必须使用业务名称选择器');
assert.match(dataRulesView, /:options="chartOptions"/, '图表范围必须使用业务名称选择器');

assert.match(previewView, /previewResult(?:\.value)?\.kind/, '预览页面必须直接消费互斥状态，不得自行推断');
assert.match(previewView, /:title="item\.name"/, '命中规则必须以业务名称字段作为主标题');
assert.doesNotMatch(previewView, /:title="item\.ruleName"/, '前端不得继续以旧规则字段作为主标题');
assert.doesNotMatch(previewView, /previewResult\.denied\s*\?\s*'error'\s*:\s*'success'/, '无限制状态不得显示为成功命中');
assert.match(previewView, /:options="analysisTableOptions"/, '独立预览必须使用分析表业务名称选择器');
assert.match(previewView, /:options="chartOptions"/, '独立预览必须使用图表业务名称选择器');
assert.doesNotMatch(previewView, /label="分析表 ID"|label="图表 ID"|请输入图表组件 ID/, '独立预览不得要求手填内部 ID');
assert.doesNotMatch(previewView, /No data/, '权限结果空态必须使用中文');

assert.match(router, /path: "\/permission\/preview"[\s\S]*title: "行权限预览"/, '路由标题必须与权威页面一致');
assert.equal((navigation.match(/key:\s*['"]PermissionPreview['"]/g) || []).length, 1, '侧栏必须只有一个行权限预览入口');

console.log('permission experience contract passed');
