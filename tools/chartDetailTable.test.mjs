import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-chart-detail-table-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('chartDetailTable.mjs', outdir);
await build({
  entryPoints: ['apps/shared/chartDetailTable.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const { buildChartDetailTable } = await import(pathToFileURL(fileURLToPath(outfile)).href);

const rows = [
  { region: '华东', revenue: 1200, conversionRate: 12.5 },
  { region: '华南', revenue: 900, conversionRate: 8.75 },
];

const detail = buildChartDetailTable({
  title: '区域销售',
  rows,
  fields: [
    { field: 'region', displayName: '区域' },
    { field: 'revenue', displayName: '销售额' },
    { field: 'conversionRate', displayName: '转化率' },
  ],
  filters: {
    日期: ['2026-07-01', '2026-07-15'],
    渠道: '天猫',
  },
  dataUpdatedAt: '2026-07-15T09:30:00.000Z',
  qualityWarnings: ['全量明细受发布策略限制，仅展示前 2 行'],
});

assert.deepEqual(
  detail.columns.map((column) => column.title),
  ['区域', '销售额', '转化率'],
  '明细列标题必须优先使用业务名',
);
assert.equal(detail.rows.length, rows.length, '明细行数必须与图表源行一致');
assert.deepEqual(
  detail.rows.map((row) => row.region),
  ['华东', '华南'],
  '明细行必须保留图表源数据值',
);
assert.deepEqual(
  detail.filterSummary,
  ['日期：2026-07-01 至 2026-07-15', '渠道：天猫'],
  '筛选摘要必须稳定且面向业务用户',
);
assert.match(detail.conclusion, /区域销售/, '结论必须包含图表标题');
assert.match(detail.conclusion, /2 行明细/, '结论必须说明明细行数');
assert.match(detail.conclusion, /数据更新于 2026-07-15 09:30/, '结论必须说明数据更新时间');
assert.match(detail.conclusion, /全量明细受发布策略限制/, '结论必须带出明细限制原因');

const empty = buildChartDetailTable({
  title: '空图表',
  rows: [],
  fields: [{ field: 'region', displayName: '区域' }],
  filters: { 区域: '华北' },
});
assert.deepEqual(empty.rows, [], '空数据不应伪造明细行');
assert.deepEqual(empty.columns, [{ key: 'region', title: '区域', dataIndex: 'region' }]);
assert.match(empty.conclusion, /当前条件下无结果/, '空数据必须解释原因而不是只给空白表头');

console.log('chart detail table tests passed');
