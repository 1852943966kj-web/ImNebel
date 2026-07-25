import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(path, 'utf8');

const [
  renderer,
  measurement,
  labelLayer,
  dashboard,
  analysis,
  portal,
] = await Promise.all([
  read('apps/shared/components/RuntimeChartRenderer.vue'),
  read('apps/shared/chartRenderedMeasurement.ts'),
  read('apps/shared/components/HorizontalBarLabelLayer.vue'),
  read('apps/admin/src/editor-components/chart/Component.vue'),
  read('apps/admin/src/views/analysis/AnalysisTableEditorView.vue'),
  read('apps/portal/src/views/portal/PortalDashboardView.vue'),
]);

for (const [name, source] of [
  ['dashboard', dashboard],
  ['analysis', analysis],
  ['portal', portal],
]) {
  assert.match(source, /RuntimeChartRenderer/, `${name} must use the shared renderer`);
  assert.doesNotMatch(
    source,
    /from ['"][^'"]*(chartGeometry|chartViewport|categoryNavigator|chartRenderedMeasurement|horizontalBarLabelGeometry)/,
    `${name} must not import competing chart geometry rules`,
  );
}

assert.doesNotMatch(
  measurement,
  /placement|readableColor|safe-rail|scrollX|scrollY/,
  'rendered measurement must only collect facts, not label or scroll decisions',
);
assert.doesNotMatch(
  labelLayer,
  /ChartSpec|resolveChartGeometry|contrast|luminance|getModel/,
  'horizontal label layer must only render final decisions',
);
assert.doesNotMatch(
  renderer,
  /4\.5|safeRailWidth|minimumCategorySpan|readableLabelColor/,
  'renderer must not own geometry strategy constants',
);

console.log('chart geometry ownership tests passed');
