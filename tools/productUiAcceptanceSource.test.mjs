import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function read(path) {
  return readFile(path, 'utf8').catch(() => '');
}

const [databaseHelper, remediationE2e, governanceE2e, acceptanceRunner] = await Promise.all([
  read('scripts/product_ui_test_database.mjs'),
  read('apps/backend/test/product-ui-remediation.e2e-spec.ts'),
  read('apps/backend/test/governance-contract.e2e-spec.ts'),
  read('scripts/product_ui_acceptance_check.mjs'),
]);

assert.match(databaseHelper, /product_ui_test_/, '临时数据库必须使用固定测试前缀');
assert.match(databaseHelper, /CREATE DATABASE/, '临时数据库助手必须创建独立 PostgreSQL 数据库');
assert.match(databaseHelper, /TEMPLATE/, '临时数据库必须从现有结构模板克隆');
assert.match(databaseHelper, /DROP DATABASE/, '临时数据库助手必须支持销毁测试数据库');
assert.match(databaseHelper, /pg_terminate_backend/, '销毁前必须回收临时数据库连接');
assert.doesNotMatch(databaseHelper, /console\.log\([^\n]*(DATABASE_URL|password|username)/, '数据库助手不得输出连接凭据');

for (const [path, source] of [
  ['product-ui-remediation.e2e-spec.ts', remediationE2e],
  ['governance-contract.e2e-spec.ts', governanceE2e],
]) {
  assert.match(source, /PRODUCT_UI_TEST_DATABASE_URL/, `${path} 必须只接受显式测试数据库连接`);
  assert.match(source, /product_ui_test_/, `${path} 必须拒绝非测试前缀数据库`);
  assert.match(source, /testPrefix/, `${path} 测试数据必须使用唯一前缀`);
  assert.match(source, /afterAll/, `${path} 必须清理测试数据和连接`);
}

for (const token of ['publish', 'republish', 'offline', 'transaction']) {
  assert.match(remediationE2e, new RegExp(token, 'i'), `发布 E2E 缺少 ${token} 验证`);
}
for (const token of ['row permission', 'field permission', 'cross-role', 'audit']) {
  assert.match(governanceE2e, new RegExp(token, 'i'), `治理 E2E 缺少 ${token} 验证`);
}

for (const role of ['producer', 'viewer', 'administrator']) {
  assert.match(acceptanceRunner, new RegExp(`role:\\s*['\"]${role}['\"]`), `验收脚本缺少 ${role} 路径`);
}
for (const viewport of ['1440, height: 900', '1366, height: 768', '1024, height: 640']) {
  assert.ok(acceptanceRunner.includes(viewport), `验收脚本缺少视口：${viewport}`);
}
assert.match(acceptanceRunner, /failedResponses/, '验收脚本必须记录失败响应');
assert.match(acceptanceRunner, /consoleMessages/, '验收脚本必须记录控制台错误和警告');
assert.match(acceptanceRunner, /visual-contract\.json/, '验收脚本必须写入固定视觉合同');
assert.match(acceptanceRunner, /PRODUCT_UI_ADMIN_USERNAME/, '验收脚本必须从环境读取管理端凭据');
assert.match(acceptanceRunner, /PRODUCT_UI_PORTAL_USERNAME/, '验收脚本必须从环境读取门户凭据');
for (const token of [
  "ar.subject_type in ('all', '*')",
  "ar.subject_type = 'role'",
  "ar.subject_type in ('dept', 'department')",
  'sys_user_role_rel',
  'u.dept_id',
]) {
  assert.match(acceptanceRunner, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `门户账号自动发现必须覆盖权限主体：${token}`);
}
assert.match(acceptanceRunner, /async function exerciseViewerDashboard/, '验收脚本必须在看板页执行查阅者交互');
assert.match(acceptanceRunner, /assert\.equal\(\s*await trigger\.count\(\),\s*1/, '图表明细入口缺失时必须失败，不能静默跳过');
assert.doesNotMatch(acceptanceRunner, /if\s*\(await trigger\.count\(\)\s*===\s*1\)/, '图表明细不得使用可选分支规避验收');
assert.match(acceptanceRunner, /name:\s*['"]下一页['"]/, '查阅者路径必须验证看板第二页');
assert.match(acceptanceRunner, /assert\.ok\(pageResult\.meaningfulText/, '每个角色页面都必须验证有效正文');
assert.match(acceptanceRunner, /PRODUCT_UI_ALLOW_MUTATIONS/, '可写浏览器验收必须由显式测试开关保护');
assert.match(acceptanceRunner, /name:\s*['"]已收藏['"]/, '收藏验收必须按真实按钮状态恢复原始测试数据');
assert.match(acceptanceRunner, /viewerInteractionState\s*=\s*\{\s*initiallyFavorite:\s*undefined\s*\}[\s\S]{0,180}exerciseViewerDashboard\(page,\s*viewerInteractionState\)/, '收藏原始状态必须在交互返回前交给 finally 清理');
for (const interaction of ['twoPageRead', 'detailOpenedByKeyboard', 'focusRestored', 'favoriteToggled', 'favoriteRestored']) {
  assert.match(acceptanceRunner, new RegExp(`${interaction}:\\s*(?:true|false)`), `验收报告缺少 ${interaction} 结构化证据`);
}

console.log('product UI acceptance source contract passed');
