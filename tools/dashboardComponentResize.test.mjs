import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createPinia, setActivePinia } from 'pinia';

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

  const {
    bindPointerTransformListeners,
    createAnimationFrameCommitter,
    resizeComponentRect,
    resolveMinimumComponentUnits,
  } = await import(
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
  }), { x: 90, y: 50, sizeX: 6, sizeY: 4 }, 'resize must remain inside the parent canvas without moving opposite edges');

  assert.deepEqual(resizeComponentRect({
    ...base,
    direction: 'se',
    scale: 0.5,
    deltaPixels: { x: 40, y: 20 },
  }), expectedByDirection.se, 'screen deltas must be converted through the canvas scale');

  const legacyStart = { x: 10, y: 10, sizeX: 3, sizeY: 2 };
  const legacyExpected = {
    n: { x: 10, y: 7, sizeX: 3, sizeY: 5 },
    s: { x: 10, y: 10, sizeX: 3, sizeY: 5 },
    e: { x: 10, y: 10, sizeX: 5, sizeY: 2 },
    w: { x: 8, y: 10, sizeX: 5, sizeY: 2 },
    ne: { x: 10, y: 7, sizeX: 5, sizeY: 5 },
    nw: { x: 8, y: 7, sizeX: 5, sizeY: 5 },
    se: { x: 10, y: 10, sizeX: 5, sizeY: 5 },
    sw: { x: 8, y: 10, sizeX: 5, sizeY: 5 },
  };
  for (const [direction, expected] of Object.entries(legacyExpected)) {
    assert.deepEqual(resizeComponentRect({
      ...base,
      start: legacyStart,
      direction,
      deltaPixels: { x: direction.includes('w') ? -20 : 20, y: direction.includes('n') ? -20 : 20 },
    }), expected, `${direction} must not mutate a legacy component's inactive axis`);
  }

  const frameQueue = new Map();
  const cancelledFrames = [];
  const frameCommits = [];
  let nextFrameId = 1;
  const committer = createAnimationFrameCommitter({
    requestFrame: (callback) => {
      const id = nextFrameId++;
      frameQueue.set(id, callback);
      return id;
    },
    cancelFrame: (id) => {
      cancelledFrames.push(id);
      frameQueue.delete(id);
    },
    commit: (value) => frameCommits.push(value),
  });
  committer.schedule('first');
  committer.schedule('latest');
  assert.equal(frameQueue.size, 1, 'multiple moves in one frame must schedule one callback');
  assert.deepEqual(frameCommits, []);
  const [firstFrameId, firstFrame] = [...frameQueue.entries()][0];
  frameQueue.delete(firstFrameId);
  firstFrame();
  assert.deepEqual(frameCommits, ['latest'], 'the frame must commit only the latest move');
  committer.schedule('mouseup-final');
  committer.flush();
  assert.deepEqual(frameCommits, ['latest', 'mouseup-final'], 'mouseup flush must synchronously commit the final move');
  assert.equal(cancelledFrames.length, 1, 'mouseup flush must cancel its pending frame');
  committer.schedule('discard-on-unmount');
  committer.dispose();
  assert.equal(frameQueue.size, 0, 'unmount must cancel the pending frame');
  assert.deepEqual(frameCommits, ['latest', 'mouseup-final']);

  const pointerListeners = new Map();
  const removedPointerTypes = [];
  const releasePointerListeners = bindPointerTransformListeners({
    addEventListener: (type, listener) => pointerListeners.set(type, listener),
    removeEventListener: (type, listener) => {
      if (pointerListeners.get(type) === listener) pointerListeners.delete(type);
      removedPointerTypes.push(type);
    },
  }, () => {}, () => {});
  assert.deepEqual([...pointerListeners.keys()].sort(), ['mousemove', 'mouseup']);
  releasePointerListeners();
  assert.equal(pointerListeners.size, 0);
  assert.deepEqual(removedPointerTypes.sort(), ['mousemove', 'mouseup']);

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
  assert.match(editorComponentSource, /<Teleport to="body">/, 'resize preview must escape the scaled and clipped canvas');
  assert.match(editorComponentSource, /--editor-resize-handle-size/, 'resize handles must retain a stable screen-space hit target');
  assert.match(editorComponentSource, /resizePreviewElement[\s\S]*getBoundingClientRect/, 'preview placement must use its measured screen size');
  assert.doesNotMatch(editorComponentSource, /resize-size-preview--inside/, 'preview fallback must not cover chart content');
  assert.match(editorComponentSource, /transformStart/, 'pointer transforms must publish their starting rectangle');
  assert.match(editorComponentSource, /transformEnd/, 'pointer transforms must publish their final rectangle');
  assert.match(dashboardEditorSource, /handleComponentTransformStart/, 'the editor view must retain each transform start');
  assert.match(dashboardEditorSource, /handleComponentTransformEnd/, 'the editor view must commit each transform end');
  assert.match(dashboardEditorSource, /store\.commitComponentTransform/, 'the editor view must delegate one-time snapshot creation to the store');
  const commitBlock = dashboardStoreSource.match(/function commitComponentTransform[\s\S]*?\n  \}/)?.[0] || '';
  assert.match(commitBlock, /recordSnapshot\(\)/, 'a changed transform must create one final snapshot');
  assert.match(commitBlock, /return false/, 'an unchanged transform must not create a snapshot');

  const storeOutfile = resolve(outdir, 'dashboardEditorStore.mjs');
  await build({
    entryPoints: [resolve('apps/admin/src/stores/dashboardEditor.ts')],
    outfile: storeOutfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    alias: {
      '@': resolve('apps/admin/src'),
      '@shared': resolve('apps/shared'),
      '@sanqingqi/schemas': resolve('packages/schemas/src/index.ts'),
    },
    external: ['vue', 'pinia'],
  });
  const { useDashboardEditorStore } = await import(`${pathToFileURL(storeOutfile).href}?v=${Date.now()}`);
  setActivePinia(createPinia());
  const store = useDashboardEditorStore();
  store.loadConfig([{
    id: 'resize-test',
    componentCode: 'resize-test',
    innerType: 'text',
    pageId: 'page_1',
    x: 2,
    y: 3,
    sizeX: 10,
    sizeY: 8,
    style: { width: 200, height: 160, opacity: 1 },
    attr: { isShow: true },
    commonBackground: {},
    viewConfig: {},
  }], {
    width: 1920,
    height: 1080,
    scale: 1,
    grid: 10,
    layoutMode: 'commandScreen',
    backgroundColor: '#ffffff',
    backgroundImage: null,
  });
  const component = store.componentData.find((item) => item.id === 'resize-test');
  const start = { x: component.x, y: component.y, sizeX: component.sizeX, sizeY: component.sizeY };
  const snapshotCount = store.snapshotData.length;
  store.updateComponentPosition(component.id, { sizeX: component.sizeX + 1 });
  assert.equal(store.commitComponentTransform(component.id, start), true);
  assert.equal(store.snapshotData.length, snapshotCount + 1, 'a changed interaction must add exactly one snapshot');
  const final = { x: component.x, y: component.y, sizeX: component.sizeX, sizeY: component.sizeY };
  assert.equal(store.commitComponentTransform(component.id, final), false);
  assert.equal(store.snapshotData.length, snapshotCount + 1, 'an unchanged interaction must add no snapshot');

  console.log('dashboard component resize tests passed');
} finally {
  await rm(outdir, { recursive: true, force: true });
}
