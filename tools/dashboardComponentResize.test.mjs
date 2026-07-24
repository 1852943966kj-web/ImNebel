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
    bindScreenGeometryTracking,
    createAnimationFrameCommitter,
    createTransformFinisher,
    resizeComponentRect,
    resolvePendingComponentScreenRect,
    resolveResizePreviewPlacement,
    resolveMinimumComponentUnits,
    resolveTransformOverlayLayout,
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

  const finishEvents = [];
  const finishTransform = createTransformFinisher({
    flush: () => finishEvents.push('flush'),
    clearGuide: () => finishEvents.push('guide'),
    cleanup: () => finishEvents.push('cleanup'),
    finish: () => finishEvents.push('finish'),
  });
  assert.equal(finishTransform(), true);
  assert.equal(finishTransform(), false, 'mouseup and unmount must not finish one transform twice');
  assert.deepEqual(finishEvents, ['flush', 'guide', 'cleanup', 'finish']);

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

  const measuredAtScale042 = resolvePendingComponentScreenRect({
    measuredScreenRect: { left: 200, top: 160, width: 42, height: 42 },
    measuredComponentRect: { x: 10, y: 10, sizeX: 5, sizeY: 5 },
    pendingComponentRect: { x: 9, y: 10, sizeX: 6, sizeY: 5 },
    unitScreenPixels: 8.4,
  });
  assert.deepEqual(measuredAtScale042, {
    left: 191.6,
    top: 160,
    width: 50.4,
    height: 42,
  }, 'pending geometry must be derived from the latest measured screen and logical rects');
  assert.deepEqual(resolvePendingComponentScreenRect({
    measuredScreenRect: { left: 160, top: 120, width: 42, height: 42 },
    measuredComponentRect: { x: 10, y: 10, sizeX: 5, sizeY: 5 },
    pendingComponentRect: { x: 9, y: 10, sizeX: 6, sizeY: 5 },
    unitScreenPixels: 8.4,
  }), {
    left: 151.6,
    top: 120,
    width: 50.4,
    height: 42,
  }, 'canvas scroll must move pending controls with the latest measured component');
  assert.deepEqual(resolvePendingComponentScreenRect({
    measuredScreenRect: { left: 160, top: 120, width: 50, height: 50 },
    measuredComponentRect: { x: 9, y: 10, sizeX: 6, sizeY: 5 },
    pendingComponentRect: { x: 9, y: 10, sizeX: 7, sizeY: 5 },
    unitScreenPixels: 10,
  }), {
    left: 160,
    top: 120,
    width: 60,
    height: 50,
  }, 'fit-scale changes must use the new measured size and current screen unit');

  const screenListeners = new Map();
  const removedScreenTypes = [];
  let screenMeasurements = 0;
  let observerDisconnects = 0;
  let observerCallback = null;
  const releaseScreenGeometry = bindScreenGeometryTracking({
    target: {
      addEventListener: (type, listener) => screenListeners.set(type, listener),
      removeEventListener: (type, listener) => {
        if (screenListeners.get(type) === listener) screenListeners.delete(type);
        removedScreenTypes.push(type);
      },
    },
    element: {},
    measure: () => { screenMeasurements += 1; },
    createResizeObserver: (callback) => {
      observerCallback = callback;
      return {
        observe: () => {},
        disconnect: () => { observerDisconnects += 1; },
      };
    },
  });
  assert.equal(screenMeasurements, 1, 'tracking must measure immediately');
  screenListeners.get('scroll')();
  screenListeners.get('resize')();
  observerCallback();
  assert.equal(screenMeasurements, 4, 'scroll, window resize and element resize must all remeasure');
  const staleScreenCallbacks = [...screenListeners.values(), observerCallback];
  releaseScreenGeometry();
  releaseScreenGeometry();
  assert.equal(screenListeners.size, 0);
  assert.deepEqual(removedScreenTypes.sort(), ['resize', 'scroll']);
  assert.equal(observerDisconnects, 1, 'screen geometry observer cleanup must be idempotent');
  staleScreenCallbacks.forEach((callback) => callback());
  assert.equal(screenMeasurements, 4, 'cleaned up listeners and observer callbacks must stop updating geometry');

  const intersects = (first, second) => first.left < second.left + second.width
    && first.left + first.width > second.left
    && first.top < second.top + second.height
    && first.top + first.height > second.top;
  const contains = (rect, point) => point.x >= rect.left
    && point.x <= rect.left + rect.width
    && point.y >= rect.top
    && point.y <= rect.top + rect.height;
  for (const scale of [0.1, 0.42, 1, 4]) {
    for (const logicalSize of [40, 100]) {
      const layout = resolveTransformOverlayLayout({
        componentRect: { left: 200, top: 160, width: logicalSize * scale, height: logicalSize * scale },
        viewport: { width: 1440, height: 900 },
        minimumInteractiveSize: 36,
        handleSize: 9,
        margin: 4,
      });
      assert.equal(layout.frame.width >= 36, true);
      assert.equal(layout.frame.height >= 36, true);
      const entries = Object.entries(layout.handles);
      for (let index = 0; index < entries.length; index += 1) {
        const [direction, rect] = entries[index];
        const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        const hits = entries.filter(([, candidate]) => contains(candidate, center)).map(([name]) => name);
        assert.deepEqual(hits, [direction], `${scale}/${logicalSize}/${direction} center must hit one handle`);
        for (let next = index + 1; next < entries.length; next += 1) {
          assert.equal(intersects(rect, entries[next][1]), false, `${scale}/${logicalSize} handles must not overlap`);
        }
      }
    }
  }

  for (const [direction, host] of Object.entries({
    n: { left: 200, top: 120, width: 180, height: 220 },
    s: { left: 200, top: 120, width: 180, height: 220 },
    e: { left: 200, top: 120, width: 420, height: 120 },
    w: { left: 80, top: 120, width: 300, height: 120 },
  })) {
    const preview = resolveResizePreviewPlacement({
      hostRect: host,
      previewSize: { width: 90, height: 26 },
      viewport: { width: 1000, height: 700 },
      preferredDirection: direction,
      gap: 8,
      margin: 8,
    });
    assert.equal(intersects(host, preview.rect), false, `${direction} preview must remain outside the latest host rect`);
  }
  for (const host of [
    { left: 0, top: 120, width: 180, height: 120 },
    { left: 820, top: 120, width: 180, height: 120 },
    { left: 200, top: 0, width: 180, height: 120 },
    { left: 200, top: 580, width: 180, height: 120 },
  ]) {
    const preview = resolveResizePreviewPlacement({
      hostRect: host,
      previewSize: { width: 90, height: 26 },
      viewport: { width: 1000, height: 700 },
      preferredDirection: 'e',
      gap: 8,
      margin: 8,
    });
    assert.equal(preview.rect.left >= 8 && preview.rect.top >= 8, true);
    assert.equal(preview.rect.left + preview.rect.width <= 992, true);
    assert.equal(preview.rect.top + preview.rect.height <= 692, true);
    assert.equal(intersects(host, preview.rect), false, 'edge preview must choose another external side');
  }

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
  assert.match(editorComponentSource, /transform-interaction-overlay/, 'all resize handles must render in the screen-space overlay');
  assert.match(editorComponentSource, /componentScreenRect/, 'overlay geometry must be stored as reactive screen state after DOM updates');
  assert.match(editorComponentSource, /measuredComponentRect/, 'pending geometry must use the logical rect captured with the latest screen measurement');
  assert.match(editorComponentSource, /bindScreenGeometryTracking/, 'scroll, resize and element measurement lifecycle must share one cleanup path');
  assert.doesNotMatch(editorComponentSource, /resizePreviewElement/, 'preview placement must use a stable size without a forced layout read');
  assert.match(editorComponentSource, /previewSize:\s*RESIZE_PREVIEW_SIZE/, 'preview placement must use the stable preview dimensions');
  assert.doesNotMatch(editorComponentSource, /resize-size-preview--inside/, 'preview fallback must not cover chart content');
  assert.match(editorComponentSource, /<button[\s\S]*class="resize-handle"/, 'resize handles must be keyboard-focusable buttons');
  assert.match(editorComponentSource, /:aria-label="resizeHandleAriaLabel\(direction\)"/, 'each resize handle must expose its direction');
  assert.match(editorComponentSource, /@keydown="handleResizeKeydown\(\$event, direction\)"/, 'resize handles must support keyboard resizing');
  assert.match(editorComponentSource, /function finishActiveTransform/, 'mouseup and unmount must share one idempotent transform finish path');
  assert.match(editorComponentSource, /onBeforeUnmount\(\(\) => \{[\s\S]*finishActiveTransform\(\)[\s\S]*resizeCommitter\.dispose\(\)/, 'unmount must flush and finish the active transform before disposing frames');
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
