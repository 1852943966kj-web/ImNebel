import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const colorLiteralPattern = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi;
const characterGraphicPattern = /&#(?:9670|9671|11044|11045);|[◆◇⬟⬢]/u;

async function readRequired(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} 必须存在：${error.message}`);
  }
}

const governedFiles = new Map([
  ['apps/admin/src/App.vue', 0],
  ['apps/portal/src/App.vue', 0],
  ['apps/admin/src/style.css', 0],
  ['apps/portal/src/style.css', 0],
  ['apps/admin/src/views/LoginView.vue', 0],
  ['apps/portal/src/views/LoginView.vue', 0],
  ['apps/admin/src/views/components/PageHeader.vue', 0],
  ['apps/shared/components/ProductBrand.vue', 0],
  ['apps/shared/components/ProductPageHeader.vue', 0],
  ['apps/admin/src/views/WorkspaceView.vue', 1],
  ['apps/admin/src/views/data-center/DataCenterHubView.vue', 13],
  ['apps/admin/src/views/dashboard-center/DashboardsView.vue', 3],
  ['apps/admin/src/views/publish-center/PublishDashboardsView.vue', 0],
  ['apps/admin/src/views/permission/PermissionFunctionsView.vue', 0],
  ['apps/admin/src/views/permission/DashboardAccessView.vue', 1],
  ['apps/admin/src/views/permission/DataRulesView.vue', 0],
  ['apps/admin/src/views/permission/FieldRulesView.vue', 1],
  ['apps/admin/src/views/permission/PermissionPreviewView.vue', 7],
  ['apps/admin/src/views/audit/AuditOverviewView.vue', 0],
]);

for (const [path, legacyAllowance] of governedFiles) {
  const source = await readRequired(path);
  const literals = source.match(colorLiteralPattern) || [];
  assert.ok(
    literals.length <= legacyAllowance,
    `${path} 新增了未治理颜色：当前 ${literals.length}，允许的既有上限 ${legacyAllowance}；请改用 product token`,
  );
  assert.ok(!characterGraphicPattern.test(source), `${path} 不得使用字符图形代替品牌或图标`);
  characterGraphicPattern.lastIndex = 0;
}

const tokenSource = await readRequired('apps/shared/productUiTokens.css');
assert.ok(tokenSource.includes('/* Product UI canonical tokens */'), '共享 token 文件必须明确 canonical 边界');

const explicitAllowlist = [
  'apps/shared/dashboardThemes.ts',
  'apps/shared/dashboard-templates/',
  'apps/shared/chartPresentation.ts',
  'apps/shared/chartRuntimeOption.ts',
];
for (const path of explicitAllowlist) {
  assert.ok(
    path.includes('dashboard') || path.includes('chart'),
    `样式治理 allowlist 只能包含图表主题、可视化 palette 或模板资产：${path}`,
  );
}

console.log(`product UI style governance passed: ${governedFiles.size} governed files`);
