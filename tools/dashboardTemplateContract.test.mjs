import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-template-contract-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('dashboard-template.mjs', outdir);
await build({
  entryPoints: ['packages/schemas/src/dashboard-template.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const contract = await import(pathToFileURL(fileURLToPath(outfile)).href);

const thumbnailPath = '/dashboard-templates/thumbnails/contract-fixture.png';
const valid = {
  id: 'contract-fixture',
  version: 1,
  name: '契约样板',
  description: '测试模板',
  industry: 'ecommerce',
  style: 'clear-operations',
  form: 'single-page',
  themeId: 'platform-operations-light',
  canvas: { width: 1920, height: 1080, grid: 10 },
  pages: [{ id: 'overview', name: '运营总览', order: 1 }],
  analysisSlots: [{ id: 'main', label: '经营分析表', required: true }],
  fieldRoles: [
    {
      id: 'date',
      label: '日期',
      analysisSlotId: 'main',
      role: 'dimension',
      expectedTypes: ['date', 'datetime'],
      required: true,
      aliases: ['日期'],
    },
    {
      id: 'sales',
      label: '销售额',
      analysisSlotId: 'main',
      role: 'measure',
      expectedTypes: ['number'],
      aggregation: 'SUM',
      required: true,
      aliases: ['GMV'],
    },
  ],
  filterContexts: [{ id: 'date', label: '日期', roleId: 'date', scope: 'global' }],
  assets: {
    thumbnail: thumbnailPath,
    entries: [
      {
        path: thumbnailPath,
        kind: 'thumbnail',
        origin: 'original',
        license: 'project-original',
        sha256: 'a'.repeat(64),
      },
    ],
  },
  demoFixtureId: 'contract-fixture',
  components: [
    {
      id: 'sales-chart',
      pageId: 'overview',
      kind: 'chart',
      label: '销售趋势',
      position: { x: 2, y: 8, sizeX: 92, sizeY: 42 },
      requiredRoleIds: ['date', 'sales'],
      optional: false,
      chart: {
        analysisSlotId: 'main',
        chartType: 'line',
        title: '销售趋势',
        dimensions: [{ id: 'date', fieldRoleId: 'date' }],
        measures: [{ id: 'sales', kind: 'value', fieldRoleId: 'sales', aggregation: 'SUM' }],
        encodings: { x: ['date'], y: ['sales'], line: ['sales'] },
        visual: {},
        interaction: {},
      },
    },
  ],
  fingerprint: 'contract-fixture-v1',
};

assert.deepEqual(contract.validateDashboardTemplateDefinition(valid), {
  valid: true,
  diagnostics: [],
});
assert.equal(
  contract.validateDashboardTemplateDefinition({
    ...valid,
    canvas: { width: 1440, height: 900, grid: 10 },
  }).valid,
  false,
);
assert.equal(
  contract.validateDashboardTemplateDefinition({
    ...valid,
    assets: { ...valid.assets, thumbnail: 'https://example.com/template.png' },
  }).valid,
  false,
);
assert.equal(contract.validateDashboardTemplateDefinition({ ...valid, pages: [] }).valid, false);
assert.equal(contract.validateDashboardTemplateCatalog([valid, valid]).valid, false);

const [validComponent] = valid.components;
const [validFieldRole] = valid.fieldRoles;

assert.equal(
  contract.validateDashboardTemplateDefinition({
    ...valid,
    components: [{ ...validComponent, pageId: 'missing-page' }],
  }).valid,
  false,
  '组件引用的页面必须存在',
);
assert.equal(
  contract.validateDashboardTemplateDefinition({
    ...valid,
    components: [
      {
        ...validComponent,
        chart: { ...validComponent.chart, analysisSlotId: 'missing-slot' },
      },
    ],
  }).valid,
  false,
  '图表引用的分析槽必须存在',
);
assert.equal(
  contract.validateDashboardTemplateDefinition({
    ...valid,
    fieldRoles: [{ ...validFieldRole, analysisSlotId: 'missing-slot' }, valid.fieldRoles[1]],
  }).valid,
  false,
  '字段角色引用的分析槽必须存在',
);
assert.equal(
  contract.validateDashboardTemplateDefinition({
    ...valid,
    components: [{ ...validComponent, requiredRoleIds: ['missing-role'] }],
  }).valid,
  false,
  '组件引用的字段角色必须存在',
);
assert.equal(
  contract.validateDashboardTemplateDefinition({
    ...valid,
    components: [
      {
        ...validComponent,
        chart: {
          ...validComponent.chart,
          dimensions: [{ id: 'date', fieldRoleId: 'missing-role' }],
        },
      },
    ],
  }).valid,
  false,
  '图表维度引用的字段角色必须存在',
);
assert.equal(
  contract.validateDashboardTemplateDefinition({
    ...valid,
    assets: { ...valid.assets, entries: [] },
  }).valid,
  false,
  '声明的缩略图必须存在对应资源条目',
);

console.log('dashboard template contract tests passed');
