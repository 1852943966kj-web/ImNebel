import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { reactive } from 'vue';

const outdir = new URL('../.tmp-dashboard-template-resolver-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('dashboard-template-resolver.mjs', outdir);
await build({
  entryPoints: ['apps/shared/dashboard-templates/index.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const resolver = await import(pathToFileURL(fileURLToPath(outfile)).href);

const sourceFields = [
  { field: 'date', displayName: '销售日期', type: 'date' },
  { field: 'net_sales', displayName: '成交金额', type: 'decimal(18,2)' },
  { field: 'target_sales', displayName: '销售目标', type: 'number' },
  { field: 'store_name', displayName: '店铺', type: 'varchar' },
  { field: 'net_sales_text', displayName: '成交金额', type: 'varchar' },
  { field: 'annual_target', displayName: '年度销售目标', type: 'decimal' },
];

const template7 = resolver.getDashboardTemplate('ecommerce-operations-command');
assert.ok(template7);
const netSalesRole = template7.fieldRoles.find((role) => role.id === 'netSales');
const targetSalesRole = template7.fieldRoles.find((role) => role.id === 'targetSales');

const codeCandidates = resolver.rankTemplateFieldCandidates(netSalesRole, sourceFields);
assert.equal(codeCandidates[0].field.field, 'net_sales');
assert.equal(codeCandidates[0].score, 100);
assert.equal(codeCandidates[0].confidence, 'high');
assert.equal(codeCandidates.some((candidate) => candidate.field.field === 'net_sales_text'), false);

const labelRole = {
  ...template7.fieldRoles.find((role) => role.id === 'date'),
  id: 'salesDay',
  label: '销售日期',
  aliases: [],
};
assert.equal(resolver.rankTemplateFieldCandidates(labelRole, sourceFields)[0].score, 90);

const aliasRole = {
  ...template7.fieldRoles.find((role) => role.id === 'store'),
  id: 'shop',
  label: '门店名称',
  aliases: ['店铺'],
};
const aliasCandidates = resolver.rankTemplateFieldCandidates(aliasRole, sourceFields);
assert.equal(aliasCandidates[0].field.field, 'store_name');
assert.equal(aliasCandidates[0].score, 80);
assert.equal(aliasCandidates[0].confidence, 'medium');

const containmentRole = { ...targetSalesRole, id: 'annualGoal', aliases: [] };
const containmentCandidates = resolver.rankTemplateFieldCandidates(containmentRole, sourceFields);
assert.equal(containmentCandidates.find((candidate) => candidate.field.field === 'annual_target').score, 60);
const containmentFields = sourceFields.filter((field) => field.field === 'annual_target');

const uniqueHigh = resolver.suggestTemplateFieldMapping(netSalesRole, sourceFields, []);
assert.equal(uniqueHigh.selected.field, 'net_sales');
assert.equal(uniqueHigh.autoSelected, true);
const ambiguousHigh = resolver.suggestTemplateFieldMapping(netSalesRole, [
  ...sourceFields,
  { field: 'netSales', displayName: '净成交金额', type: 'number' },
], []);
assert.equal(ambiguousHigh.selected, undefined);
assert.equal(ambiguousHigh.autoSelected, false);
assert.equal(resolver.suggestTemplateFieldMapping(aliasRole, sourceFields, []).selected, undefined);
assert.equal(
  resolver.suggestTemplateFieldMapping(aliasRole, sourceFields, ['shop']).selected.field,
  'store_name',
);
assert.equal(resolver.suggestTemplateFieldMapping(containmentRole, containmentFields, []).selected, undefined);
assert.equal(
  resolver.suggestTemplateFieldMapping(containmentRole, containmentFields, ['annualGoal']).selected.field,
  'annual_target',
);

const explicitFieldNames = {
  date: 'sale_date',
  platform: 'platform_code',
  store: 'store_name',
  netSales: 'net_sales',
  targetSales: 'target_sales',
};

function snakeCase(value) {
  return value.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

function completeMapping(template) {
  return {
    analysisSlots: {
      main: { analysisTableId: '42', datasetId: '9', inputNodeId: 'node_sales' },
    },
    fields: Object.fromEntries(template.fieldRoles.map((role) => [
      role.id,
      {
        field: explicitFieldNames[role.id] || snakeCase(role.id),
        displayName: role.label,
        type: role.expectedTypes[0],
      },
    ])),
    confirmedRoleIds: template.fieldRoles.map((role) => role.id),
  };
}

const mappingWithoutTargetSales = completeMapping(template7);
delete mappingWithoutTargetSales.fields.targetSales;
const invalid = resolver.validateDashboardTemplateMapping(template7, mappingWithoutTargetSales);
assert.equal(invalid.valid, false);
assert.match(invalid.diagnostics.join('\n'), /targetSales|目标/);

const template7Mapping = completeMapping(template7);
const resolved = resolver.instantiateDashboardTemplate(template7, template7Mapping, { applyMode: 'create' });
assert.equal(resolved.valid, true);
assert.equal(resolved.config.components.length, 14);
const targetRate = resolved.config.components
  .find((item) => item.id === 'business-results')
  .viewConfig.chartSpec.measures.find((item) => item.id === 'targetRate');
assert.equal(targetRate.kind, 'ratio');
assert.equal(targetRate.numerator.field, 'net_sales');
assert.equal(targetRate.denominator.field, 'target_sales');
const heroQueryPlan = resolved.config.components
  .find((item) => item.id === 'business-results')
  .viewConfig.queryPlan;
assert.equal(heroQueryPlan.requiredFields.includes('targetRate'), false);
assert.equal(heroQueryPlan.requiredFields.includes('net_sales'), true);
assert.equal(heroQueryPlan.requiredFields.includes('target_sales'), true);

for (const component of resolved.config.components.filter((item) => item.filterConfig)) {
  const blueprint = template7.components.find((item) => item.id === component.id);
  const mappedField = template7Mapping.fields[blueprint.filter.fieldRoleId].field;
  assert.equal(component.filterConfig.field, mappedField);
  assert.equal(component.filterConfig.contextKey, blueprint.filter.contextKey);
  assert.deepEqual(
    component.filterConfig.targetMappings.map((item) => item.field),
    blueprint.filter.targetComponentIds.map(() => mappedField),
  );
}

const optionalTemplate = structuredClone(template7);
optionalTemplate.id = 'optional-component-fixture';
optionalTemplate.fingerprint = 'optional-component-fixture-v1';
optionalTemplate.fieldRoles.find((role) => role.id === 'averageOrderValue').required = false;
optionalTemplate.components.find((component) => component.id === 'hero-target').optional = true;
const optionalMapping = completeMapping(optionalTemplate);
delete optionalMapping.fields.averageOrderValue;
const optionalResolved = resolver.instantiateDashboardTemplate(
  optionalTemplate,
  optionalMapping,
  { applyMode: 'create' },
);
assert.equal(optionalResolved.valid, true);
assert.equal(optionalResolved.config.components.some((item) => item.id === 'hero-target'), false);

const requiredTemplate = structuredClone(optionalTemplate);
requiredTemplate.id = 'required-component-fixture';
requiredTemplate.fingerprint = 'required-component-fixture-v1';
requiredTemplate.components.find((component) => component.id === 'hero-target').optional = false;
const requiredResolved = resolver.instantiateDashboardTemplate(
  requiredTemplate,
  optionalMapping,
  { applyMode: 'create' },
);
assert.equal(requiredResolved.valid, false);
assert.match(requiredResolved.diagnostics.join('\n'), /hero-target|客单价/);

const template8 = resolver.getDashboardTemplate('platform-operations-overview');
const template8Resolved = resolver.instantiateDashboardTemplate(
  template8,
  completeMapping(template8),
  { applyMode: 'create' },
);
assert.equal(template8Resolved.valid, true);
assert.deepEqual(
  template8Resolved.config.pages.map((page) => page.id),
  ['overview', 'platform-sales', 'refund-analysis', 'product-sales'],
);
for (const contextKey of ['date', 'platform', 'store']) {
  const filters = template8Resolved.config.components.filter((item) => item.filterConfig?.contextKey === contextKey);
  assert.equal(filters.length, 4);
}
const categoryFilters = template8Resolved.config.components.filter((item) => item.filterConfig?.contextKey === 'category');
assert.equal(categoryFilters.length, 1);
assert.equal(categoryFilters[0].pageId, 'product-sales');

const fixture7 = resolver.getDashboardTemplateDemoFixture(template7.demoFixtureId);
const fixtureSnapshot = structuredClone(fixture7);
const untouchedResult = fixture7.componentResults['sales-target-trend'];
const filteredFixture = resolver.applyTemplatePreviewFilters(fixture7, {
  filters: {
    'category-sales-ranking': [{ field: 'category', operator: 'eq', value: '家居' }],
  },
  interactionFilters: {},
  drillStates: {},
  componentIds: ['category-sales-ranking'],
});
assert.equal(filteredFixture.componentResults['category-sales-ranking'].rows.length, 1);
assert.notEqual(
  filteredFixture.componentResults['category-sales-ranking'],
  fixture7.componentResults['category-sales-ranking'],
);
assert.equal(filteredFixture.componentResults['sales-target-trend'], untouchedResult);
assert.deepEqual(fixture7, fixtureSnapshot, '预览筛选不能修改基础夹具');

const preview = resolver.instantiateDashboardTemplatePreview(template7, fixture7);
assert.equal(preview.components.every((component) => component.previewOnly === true), true);
assert.equal(preview.components.find((component) => component.id === 'business-results').previewData.state, 'ready');
const previewTable = preview.components.find((component) => component.id === 'category-detail');
assert.equal(previewTable.viewConfig.chartSpec.dimensions[0].displayName, '品类');
assert.deepEqual(
  previewTable.viewConfig.tableFields,
  ['category', 'netSales', 'targetSales', 'targetRate', 'grossProfit', 'feeRate'],
);
assert.equal(
  Object.hasOwn(previewTable.previewData.rows[0], 'feeAmount'),
  true,
  '比例计算操作数可以保留在数据行，但不得因此成为可见表格列',
);
const reactivePreview = resolver.instantiateDashboardTemplatePreview(reactive(template7), reactive(fixture7));
assert.equal(reactivePreview.components.every((component) => component.previewOnly === true), true);
assert.equal(reactivePreview.components.find((component) => component.id === 'business-results').previewData.state, 'ready');
assert.throws(() => resolver.assertNoTemplateDemoLeak(preview), /previewOnly|template-preview-only/);
assert.doesNotThrow(() => resolver.assertNoTemplateDemoLeak(resolved.config));
assert.throws(() => resolver.assertNoTemplateDemoLeak({ demoFixtureId: 'fixture' }), /demoFixtureId/);
assert.throws(() => resolver.assertNoTemplateDemoLeak({ sourceFingerprint: 'template-demo:fixture' }), /template-demo:/);
assert.throws(() => resolver.assertNoTemplateDemoLeak({ demoData: { rows: [{ sales: 1 }] } }), /demoData/);

console.log('dashboard template resolver tests passed');
