import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-interactions-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('dashboardInteractions.mjs', outdir);
await build({
  entryPoints: ['apps/shared/dashboardInteractions.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  buildInteractionFilters,
  nextDrillState,
  drillBreadcrumbItems,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

const components = [
  {
    id: 'source',
    innerType: 'chart',
    viewConfig: {
      xField: ['department'],
      clickLinkage: {
        enabled: true,
        sourceField: 'department',
        targets: [{ componentId: 'target', targetField: '归属部门' }],
      },
    },
  },
  {
    id: 'target',
    innerType: 'chart',
    viewConfig: { xField: ['owner'] },
  },
];

const filters = buildInteractionFilters(components, {
  source: { field: 'department', value: '天猫部' },
});

assert.deepEqual(filters, {
  target: [{ field: '归属部门', operator: 'eq', value: '天猫部', sourceComponentId: 'source' }],
});

assert.deepEqual(
  buildInteractionFilters(components, {
    source: { field: 'department', value: '天猫部' },
  }, 'page_2'),
  {},
);

const chart = {
  id: 'chart1',
  viewConfig: {
    drilldown: {
      enabled: true,
      levels: [
        { field: 'department', label: '部门' },
        { field: 'owner', label: '负责人' },
      ],
    },
  },
};

const drilled = nextDrillState(chart, undefined, '天猫部');
assert.deepEqual(drilled, {
  levelIndex: 1,
  path: [{ field: 'department', label: '部门', value: '天猫部', granularity: 'none' }],
});
assert.deepEqual(drillBreadcrumbItems(chart, drilled).map((item) => item.label), ['全部', '天猫部']);

console.log('dashboardInteractions tests passed');
