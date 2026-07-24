import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = resolve('.tmp-dashboard-component-resize-test');
const outfile = resolve(outdir, 'componentResize.mjs');

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

try {
  await build({
    entryPoints: [resolve('apps/admin/src/editor-components/canvas/componentResize.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });

  const { resizeComponentRect, resolveMinimumComponentUnits } = await import(
    `${pathToFileURL(outfile).href}?v=${Date.now()}`
  );

  assert.equal(resolveMinimumComponentUnits({ minimumPixels: 100, gridSize: 10 }), 5);
  assert.equal(resolveMinimumComponentUnits({ minimumPixels: 100, gridSize: 8 }), 7);

  const base = {
    start: { x: 10, y: 10, sizeX: 20, sizeY: 12 },
    gridSize: 10,
    canvasPixels: { width: 1920, height: 1080 },
    minimumPixels: 100,
  };
  const expectedByDirection = {
    n: { x: 10, y: 8, sizeX: 20, sizeY: 14 },
    s: { x: 10, y: 10, sizeX: 20, sizeY: 14 },
    e: { x: 10, y: 10, sizeX: 24, sizeY: 12 },
    w: { x: 6, y: 10, sizeX: 24, sizeY: 12 },
    ne: { x: 10, y: 8, sizeX: 24, sizeY: 14 },
    nw: { x: 6, y: 8, sizeX: 24, sizeY: 14 },
    se: { x: 10, y: 10, sizeX: 24, sizeY: 14 },
    sw: { x: 6, y: 10, sizeX: 24, sizeY: 14 },
  };
  for (const [direction, expected] of Object.entries(expectedByDirection)) {
    assert.deepEqual(resizeComponentRect({
      ...base,
      direction,
      deltaPixels: { x: direction.includes('w') ? -80 : 80, y: direction.includes('n') ? -40 : 40 },
    }), expected, `${direction} resize must preserve its opposite edges`);
  }

  const northwest = resizeComponentRect({
    ...base,
    direction: 'nw',
    start: { x: 1, y: 1, sizeX: 5, sizeY: 5 },
    deltaPixels: { x: -120, y: -120 },
  });
  assert.equal(northwest.x >= 0 && northwest.y >= 0, true);
  assert.equal(northwest.sizeX >= 5 && northwest.sizeY >= 5, true);

  assert.deepEqual(resizeComponentRect({
    ...base,
    direction: 'se',
    start: { x: 90, y: 50, sizeX: 6, sizeY: 4 },
    deltaPixels: { x: 400, y: 400 },
  }), { x: 90, y: 49, sizeX: 6, sizeY: 5 }, 'resize must remain inside the parent canvas');

  assert.deepEqual(resizeComponentRect({
    ...base,
    direction: 'se',
    scale: 0.5,
    deltaPixels: { x: 40, y: 20 },
  }), expectedByDirection.se, 'screen deltas must be converted through the canvas scale');

  const [editorComponentSource, dashboardEditorSource, dashboardStoreSource] = await Promise.all([
    readFile('apps/admin/src/editor-components/canvas/EditorComponent.vue', 'utf8'),
    readFile('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8'),
    readFile('apps/admin/src/stores/dashboardEditor.ts', 'utf8'),
  ]);
  assert.match(editorComponentSource, /resizeComponentRect/, 'editor resize must delegate geometry to the pure solver');
  assert.doesNotMatch(editorComponentSource, /if \(resizeDir\.includes/, 'editor must not retain eight inline geometry branches');
  assert.match(editorComponentSource, /requestAnimationFrame/, 'resize updates must be limited to one commit per animation frame');
  assert.match(editorComponentSource, /cancelAnimationFrame/, 'pending resize frames must be cancellable');
  assert.match(editorComponentSource, /onBeforeUnmount/, 'global listeners and frames must be cleaned up on unmount');
  assert.match(editorComponentSource, /aria-live="polite"/, 'resize dimensions must be exposed as a polite live status');
  assert.match(editorComponentSource, /resize-size-preview/, 'resize dimensions must have a stable preview surface');
  assert.match(editorComponentSource, /transformStart/, 'pointer transforms must publish their starting rectangle');
  assert.match(editorComponentSource, /transformEnd/, 'pointer transforms must publish their final rectangle');
  assert.match(dashboardEditorSource, /handleComponentTransformStart/, 'the editor view must retain each transform start');
  assert.match(dashboardEditorSource, /handleComponentTransformEnd/, 'the editor view must commit each transform end');
  assert.match(dashboardEditorSource, /store\.commitComponentTransform/, 'the editor view must delegate one-time snapshot creation to the store');
  const commitBlock = dashboardStoreSource.match(/function commitComponentTransform[\s\S]*?\n  \}/)?.[0] || '';
  assert.match(commitBlock, /recordSnapshot\(\)/, 'a changed transform must create one final snapshot');
  assert.match(commitBlock, /return false/, 'an unchanged transform must not create a snapshot');

  console.log('dashboard component resize tests passed');
} finally {
  await rm(outdir, { recursive: true, force: true });
}
