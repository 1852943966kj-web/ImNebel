import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile('tools/dashboardFilterPermissionFixture.mjs', 'utf8');

assert.match(source, /QA_PERMISSION_DASHBOARD_CODE/, 'fixture 必须使用稳定代码被重复发现');
assert.match(source, /QA_PERMISSION_SOURCE_DASHBOARD_ID/, 'fixture 必须显式声明克隆来源，不能扫描并修改业务看板');
assert.match(source, /dashboardCode\s*===\s*permissionDashboardCode/, 'fixture 必须按精确代码复用已有看板');
assert.match(source, /optionSource:\s*{[\s\S]*mode:\s*'field'/, 'fixture 必须保存字段型动态筛选器');
assert.match(source, /targetMappings:\s*\[/, 'fixture 必须保存显式目标字段映射');
assert.match(source, /const commonScope\s*=\s*{[\s\S]*type:\s*'dashboard'[\s\S]*dashboardId:/, '行权限必须限定在 QA 看板范围');
assert.match(source, /allowAll:\s*true/, 'fixture 必须为管理员建立同 revision 的全量选项基线');
assert.match(source, /restrictedAllowedValue/, 'fixture 必须从真实选项域选取受限允许值');
assert.match(source, /expectedConfigRevision/, '发布必须绑定刚保存的配置 revision');
assert.doesNotMatch(source, /DELETE.*dashboards|\/api\/admin\/dashboards\/\$\{[^}]+\}[^'`]*delete/is, 'fixture 不得删除业务看板');

console.log('dashboard filter permission fixture contract passed');
