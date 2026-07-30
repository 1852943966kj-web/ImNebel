import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-portal-dashboard-presentation-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('dashboardPresentation.mjs', outdir);
await build({
  entryPoints: ['apps/shared/dashboardPresentation.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const presentation = await import(pathToFileURL(fileURLToPath(outfile)).href);

assert.equal(
  typeof presentation.resolveAdaptiveDashboardLayout,
  'function',
  'adaptive reading layout resolver must be exported',
);
assert.equal(
  typeof presentation.resolveAdaptiveDashboardItemWidth,
  'function',
  'adaptive reading item width resolver must be exported',
);
assert.equal(
  presentation.resolveAdaptiveDashboardItemWidth({ columns: 12, gap: 16, pagePadding: 24 }, { columnSpan: 6 }, 1265),
  600.5,
  '运行时容器宽度必须等于共享网格在真实阅读视口中的单元宽度',
);

function adaptiveInput(width) {
  return {
    viewport: { width, height: 900 },
    components: [
      { id: 'kpi-c', innerType: 'metricCard', x: 64, y: 1, sizeX: 24, sizeY: 8 },
      { id: 'kpi-a', innerType: 'metricCard', x: 0, y: 0, sizeX: 24, sizeY: 8 },
      { id: 'kpi-b', innerType: 'metricCard', x: 32, y: 2, sizeX: 24, sizeY: 8 },
      { id: 'trend', innerType: 'chart', x: 70, y: 31, sizeX: 32, sizeY: 16 },
      { id: 'rank', innerType: 'chart', x: 0, y: 30, sizeX: 64, sizeY: 18 },
      { innerType: 'unknown', x: Number.NaN, y: 900, sizeX: 0, sizeY: 0 },
    ],
  };
}

const desktop = presentation.resolveAdaptiveDashboardLayout(adaptiveInput(1920));
const desktop1366 = presentation.resolveAdaptiveDashboardLayout(adaptiveInput(1366));
const tablet = presentation.resolveAdaptiveDashboardLayout(adaptiveInput(1024));
const mobile = presentation.resolveAdaptiveDashboardLayout(adaptiveInput(390));

assert.equal(desktop.mode, 'adaptive-reading');
assert.equal(desktop.columns, 12);
assert.equal(desktop1366.columns, 12);
assert.equal(tablet.columns, 8);
assert.equal(mobile.columns, 4);
assert.equal(desktop.gap, 16);
assert.equal(desktop.pagePadding, 24);
assert.deepEqual(
  desktop.items.map((item) => item.id),
  ['kpi-a', 'kpi-b', 'kpi-c', 'rank', 'trend', 'component-6'],
  '阅读顺序必须稳定使用 y、x、sourceIndex、id',
);
assert.deepEqual(mobile.items.map((item) => item.id), desktop.items.map((item) => item.id));
assert.equal(desktop.items.slice(0, 3).every((item) => item.row === 0), true, 'y 差 2 以内应归入同一阅读行');
assert.deepEqual(desktop.items.slice(0, 3).map((item) => item.columnSpan), [4, 4, 4]);
assert.deepEqual(desktop.items.slice(3, 5).map((item) => item.columnSpan), [8, 4]);
assert.equal(desktop.items[5].row, 2, '巨大源 y 空白必须压缩成连续阅读行');
assert.equal(desktop.items[5].columnSpan, 12, '未知组件应安全回退为全宽');
assert.equal(typeof desktop.items[5].fallbackReason, 'string');
assert.deepEqual(tablet.items.slice(0, 3).map((item) => item.columnSpan), [4, 4, 4]);
assert.equal(tablet.items.find((item) => item.id === 'rank').columnSpan, 8);
assert.equal(tablet.items.find((item) => item.id === 'trend').columnSpan, 8);
assert.equal(mobile.items.every((item) => item.columnSpan === 4), true);
assert.equal(
  desktop.items.some((item) => 'left' in item || 'top' in item || 'transform' in item),
  false,
  '自适应投影不得输出固定坐标或缩放',
);
assert.deepEqual(
  presentation.resolveAdaptiveDashboardLayout(adaptiveInput(1920)),
  desktop,
  '相同输入必须得到确定性布局',
);

const gridSource = await readFile('apps/shared/components/DashboardReadingGrid.vue', 'utf8');
assert.match(gridSource, /grid-template-columns:\s*repeat\(/);
assert.match(gridSource, /grid-auto-flow:\s*row/);
assert.match(gridSource, /data-component-id/);
assert.doesNotMatch(gridSource, /position:\s*absolute/);
assert.doesNotMatch(gridSource, /transform\s*:/);

const chips = presentation.resolvePortalFilterChips({
  filters: [
    { id: 'date_filter', label: '日期', value: ['2026-06-01', '2026-06-30'] },
    { id: 'owner_filter', label: '负责人', value: '张三' },
    { id: 'empty_filter', label: '空筛选', value: '' },
  ],
  interactions: [
    { id: 'chart_1', label: '品类 = 女装' },
  ],
});

assert.deepEqual(chips.map((chip) => chip.label), ['日期', '负责人', '联动']);
assert.deepEqual(chips.map((chip) => chip.displayValue), ['2026-06-01 ~ 2026-06-30', '张三', '品类 = 女装']);
assert.equal(chips.every((chip) => chip.clearable), true);

console.log('portal dashboard presentation tests passed');
