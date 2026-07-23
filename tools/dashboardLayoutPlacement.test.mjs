import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const sourcePath = 'apps/shared/dashboardLayout.ts';
const source = await readFile(sourcePath, 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
});
const moduleUrl =
  'data:text/javascript;charset=utf-8,' +
  encodeURIComponent(compiled.outputText + '\n//# sourceURL=' + pathToFileURL(sourcePath).href);
const {
  arrangeImportedComponents,
  hasDashboardLayoutOverlap,
  placeDashboardComponentWithoutOverlap,
} = await import(moduleUrl);

const canvasUnits = { width: 96, height: 54 };
const makeComponent = (id, sizeX = 36, sizeY = 18) => ({ id, x: 0, y: 0, sizeX, sizeY });

const candidates = Array.from({ length: 6 }, (_, index) => makeComponent('new-' + index));

const emptyCanvasArrangement = arrangeImportedComponents([], candidates, canvasUnits, { startX: 0, startY: 0, gap: 0 });

assert.equal(emptyCanvasArrangement.placed.length, 6, '空白 1920×1080 画布应能放下 6 个默认大图表');
assert.equal(emptyCanvasArrangement.skipped.length, 0, '空白画布有空间时不应跳过图表');
assert.equal(
  hasDashboardLayoutOverlap(emptyCanvasArrangement.placed),
  false,
  '空白画布批量导入后图表之间不能重叠',
);

const existing = [makeComponent('existing', 36, 18)];
existing[0].x = 0;
existing[0].y = 0;
const arranged = arrangeImportedComponents(existing, candidates, canvasUnits, { startX: 0, startY: 0, gap: 0 });

assert.equal(arranged.placed.length, 5, '已有大图表占位时，只能放下不覆盖的 5 个默认大图表');
assert.equal(arranged.skipped.length, 1, '放不下的图表应被跳过，而不是覆盖已有组件');
assert.equal(
  hasDashboardLayoutOverlap([...existing, ...arranged.placed]),
  false,
  '自动排布后的导入图表不能和已有图表或彼此重叠',
);
for (const comp of [...emptyCanvasArrangement.placed, ...arranged.placed]) {
  assert.ok(comp.x >= 0 && comp.y >= 0, '组件坐标不能为负');
  assert.ok(comp.x + comp.sizeX <= canvasUnits.width, '组件不能超出画布右边界');
  assert.ok(comp.y + comp.sizeY <= canvasUnits.height, '组件不能超出画布底边界');
}

const fullCanvas = [makeComponent('full', 96, 54)];
const rejected = placeDashboardComponentWithoutOverlap(fullCanvas, makeComponent('blocked', 36, 18), canvasUnits);
assert.equal(rejected, null, '画布无空位时应返回 null，让调用方提示未添加，而不是覆盖已有组件');

console.log('dashboardLayoutPlacement tests passed');
