import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-template-catalog-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('dashboard-templates.mjs', outdir);
await build({
  entryPoints: ['apps/shared/dashboard-templates/index.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const catalog = await import(pathToFileURL(fileURLToPath(outfile)).href);

const expectedIds = [
  'product-operations-overview',
  'omnichannel-business-monitor',
  'management-overview',
  'organization-talent-landscape',
  'content-growth-analysis',
  'media-command-center',
  'ecommerce-operations-command',
  'platform-operations-overview',
];

assert.deepEqual(catalog.DASHBOARD_TEMPLATE_CATALOG.map((item) => item.id), expectedIds);
assert.equal(catalog.listDashboardTemplates({ industry: 'ecommerce' }).length, 4);
assert.equal(catalog.listDashboardTemplates({ industry: 'company-management' }).length, 2);
assert.equal(catalog.listDashboardTemplates({ industry: 'media' }).length, 2);
assert.equal(catalog.listDashboardTemplates({ style: 'clear-operations' }).length, 3);
assert.equal(catalog.listDashboardTemplates({ style: 'business-management' }).length, 1);
assert.equal(catalog.listDashboardTemplates({ style: 'vibrant-commerce' }).length, 1);
assert.equal(catalog.listDashboardTemplates({ style: 'immersive-dark' }).length, 3);

const ecommerceCommand = catalog.getDashboardTemplate('ecommerce-operations-command');
assert.ok(ecommerceCommand, '电商经营大屏模板必须存在');
assert.equal(ecommerceCommand.themeId, 'commerce-command-dark');
assert.equal(ecommerceCommand.style, 'vibrant-commerce');
assert.deepEqual(ecommerceCommand.pages.map((page) => page.id), ['overview']);
assert.equal(ecommerceCommand.components.length, 14);
assert.equal(ecommerceCommand.components.filter((component) => component.kind === 'text').length, 1);
assert.equal(ecommerceCommand.components.filter((component) => component.kind === 'filter').length, 4);
assert.equal(ecommerceCommand.components.filter((component) => component.kind === 'metricCard').length, 2);
assert.equal(
  ecommerceCommand.components.filter((component) => component.kind === 'chart' || component.kind === 'table').length,
  7,
);

const ecommerceCommandText = JSON.stringify(ecommerceCommand);
for (const forbiddenKeyword of [
  'inventory',
  'inbound',
  'outbound',
  'stockAge',
  'adSpend',
  'conversion',
  'traffic',
  '库存',
  '出入库',
  '入库',
  '出库',
  '投流',
  '广告',
  '流量',
  '转化阶段',
  '漏斗',
]) {
  assert.doesNotMatch(
    ecommerceCommandText,
    new RegExp(forbiddenKeyword, 'i'),
    `电商经营总览不应包含旧业务口径: ${forbiddenKeyword}`,
  );
}
assert.ok(
  ecommerceCommand.fieldRoles.some((role) => role.id === 'category' && role.label === '品类'),
  '电商经营总览必须支持品类维度',
);
assert.ok(
  ecommerceCommand.fieldRoles.some((role) => role.id === 'owner' && /负责人|人员/.test(role.label)),
  '电商经营总览必须支持人员/负责人维度',
);
assert.ok(
  ecommerceCommand.components.some((component) => component.kind === 'filter' && component.filter?.contextKey === 'owner'),
  '电商经营总览必须提供人员/负责人筛选器',
);
assert.ok(
  ecommerceCommand.fieldRoles.some((role) => role.id === 'feeAmount' && role.label === '费用额'),
  '电商经营总览必须支持费用额字段',
);
assert.ok(
  ecommerceCommand.components.some((component) => component.label === '品类销售额排行'),
  '电商经营总览必须包含品类销售额排行',
);
assert.ok(
  ecommerceCommand.components.some((component) => component.label === '人员/负责人销售贡献排行'),
  '电商经营总览必须包含人员/负责人销售贡献排行',
);
assert.ok(
  ecommerceCommand.components.some((component) => component.label === '费用率趋势'),
  '电商经营总览必须包含费用率趋势',
);
assert.ok(
  ecommerceCommand.components.some((component) => component.label === '品类经营明细表'),
  '电商经营总览必须包含品类经营明细表',
);

const ecommerceDataComponents = ecommerceCommand.components.filter((component) => (
  component.kind === 'chart' || component.kind === 'metricCard' || component.kind === 'table'
));
assert.equal(ecommerceDataComponents.length, 9);
const ecommerceDataIds = ecommerceDataComponents.map((component) => component.id).sort();
const ecommerceFilters = ecommerceCommand.components.filter((component) => component.kind === 'filter');
assert.deepEqual(
  ecommerceFilters.map((component) => component.filter.contextKey).sort(),
  ['date', 'owner', 'platform', 'store'],
);
for (const filter of ecommerceFilters) {
  assert.deepEqual(
    [...filter.filter.targetComponentIds].sort(),
    ecommerceDataIds,
    `${filter.id} 必须只联动 9 个数据组件`,
  );
}
const ecommerceFixture = catalog.getDashboardTemplateDemoFixture('ecommerce-operations-command');
assert.ok(
  ecommerceFixture.filterOptions.owner?.some((option) => String(option.label).includes('张')),
  '电商经营总览演示夹具必须提供真实负责人筛选选项',
);

const platformOperations = catalog.getDashboardTemplate('platform-operations-overview');
assert.ok(platformOperations, '平台运营总览模板必须存在');
assert.equal(platformOperations.themeId, 'platform-operations-light');
assert.deepEqual(
  platformOperations.pages.map((page) => page.id),
  ['overview', 'platform-sales', 'refund-analysis', 'product-sales'],
);

for (const page of platformOperations.pages) {
  const pageFilters = platformOperations.components.filter((component) => (
    component.pageId === page.id && component.kind === 'filter'
  ));
  const expectedContextKeys = page.id === 'product-sales'
    ? ['category', 'date', 'platform', 'store']
    : ['date', 'platform', 'store'];
  assert.deepEqual(
    pageFilters.map((component) => component.filter.contextKey).sort(),
    expectedContextKeys,
    `${page.id} 的筛选上下文不完整`,
  );
}
assert.equal(
  platformOperations.components.filter((component) => component.filter?.contextKey === 'category').length,
  1,
  '品类筛选只能出现在商品销售页',
);

const managementOverview = catalog.getDashboardTemplate('management-overview');
assert.ok(managementOverview, '经营管理总览模板必须存在');
assert.equal(managementOverview.style, 'business-management');
assert.equal(
  managementOverview.themeId,
  'business-management-light',
  '经营管理总览必须使用独立商务管理主题，不能继续借用清透运营主题',
);
assert.equal(managementOverview.assets.pageHeaderBackground, '/dashboard-templates/backgrounds/platform-operations-header.webp');

for (const template of catalog.DASHBOARD_TEMPLATE_CATALOG) {
  const fixture = catalog.getDashboardTemplateDemoFixture(template.demoFixtureId);
  assert.ok(fixture, `${template.id} 必须存在演示夹具`);
  for (const component of template.components) {
    if (!['chart', 'metricCard', 'table'].includes(component.kind)) continue;
    const result = fixture.componentResults[component.id];
    assert.ok(result, `${template.id}/${component.id} 缺少演示结果`);
    assert.equal(result.state, 'ready', `${template.id}/${component.id} 演示结果必须 ready`);
    assert.ok(result.rows.length > 0, `${template.id}/${component.id} 演示结果不能为空`);
    assert.deepEqual(result.diagnostics, []);
    assert.match(result.sourceFingerprint, /^template-demo:/);
  }
  for (const context of template.filterContexts) {
    assert.ok(
      Array.isArray(fixture.filterOptions[context.id]) && fixture.filterOptions[context.id].length > 0,
      `${template.id}/${context.id} 缺少演示筛选选项`,
    );
  }
}

assert.deepEqual(catalog.validateDashboardTemplateCatalog(catalog.DASHBOARD_TEMPLATE_CATALOG), {
  valid: true,
  diagnostics: [],
});

console.log('dashboard template catalog tests passed: 8 validated templates');
