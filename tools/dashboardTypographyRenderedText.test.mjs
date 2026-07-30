import assert from 'node:assert/strict';

import { collectRenderedTextBoundsViolations } from './dashboardTypographyRenderedText.mjs';

const baseRecord = {
  surface: 'portal-adaptive',
  zoom: 100,
  pageName: 'Small 200x150',
  componentId: 'qa_typography_gaugeFull_small',
  chartType: 'gaugeFull',
};

assert.deepEqual(
  collectRenderedTextBoundsViolations([{ ...baseRecord, renderedTextBounds: null }]),
  [{ ...baseRecord, reason: 'missing-canvas-measurement', measurement: null }],
);

const canvasRect = { x: 0, y: 0, width: 200, height: 100 };
const outside = collectRenderedTextBoundsViolations([{
  ...baseRecord,
  renderedTextBounds: {
    canvasRect,
    items: [{ role: 'series', ownerIndex: 0, text: '越界', rect: { x: 180, y: 80, width: 30, height: 12 } }],
  },
}]);
assert.equal(outside.length, 1);
assert.equal(outside[0].reason, 'text-outside-canvas');

const overlapping = collectRenderedTextBoundsViolations([{
  ...baseRecord,
  renderedTextBounds: {
    canvasRect,
    items: [
      { role: 'series', ownerIndex: 0, text: '17,226', rect: { x: 50, y: 40, width: 60, height: 18 } },
      { role: 'series', ownerIndex: 0, text: '100', rect: { x: 92, y: 48, width: 28, height: 12 } },
    ],
  },
}]);
assert.equal(overlapping.length, 1);
assert.equal(overlapping[0].reason, 'text-overlap');
assert.equal(overlapping[0].overlap.width, 18);
assert.equal(overlapping[0].overlap.height, 10);

const touchingOnly = collectRenderedTextBoundsViolations([{
  ...baseRecord,
  renderedTextBounds: {
    canvasRect,
    items: [
      { role: 'axis', ownerIndex: 0, text: 'A', rect: { x: 10, y: 10, width: 20, height: 12 } },
      { role: 'axis', ownerIndex: 0, text: 'B', rect: { x: 30, y: 10, width: 20, height: 12 } },
    ],
  },
}]);
assert.deepEqual(touchingOnly, []);

const missingEnabledSeriesLabel = collectRenderedTextBoundsViolations([{
  ...baseRecord,
  chartType: 'funnel',
  option: {
    series: [{
      type: 'funnel',
      label: { show: true },
      data: [{ name: '华东', value: 120 }],
    }],
  },
  renderedTextBounds: {
    canvasRect,
    items: [{ role: 'legend', ownerIndex: 0, text: '华东', rect: { x: 10, y: 10, width: 24, height: 12 } }],
  },
}]);
assert.equal(missingEnabledSeriesLabel.length, 1);
assert.equal(missingEnabledSeriesLabel[0].reason, 'missing-series-text-measurement');
assert.equal(missingEnabledSeriesLabel[0].ownerIndex, 0);

assert.deepEqual(
  collectRenderedTextBoundsViolations([{
    ...baseRecord,
    chartType: 'funnel',
    option: {
      series: [{
        type: 'funnel',
        label: { show: true },
        data: [{ name: '华东', value: 120 }],
      }],
    },
    renderedTextBounds: {
      canvasRect,
      items: [{ role: 'series', ownerIndex: 0, text: '华东 120', rect: { x: 50, y: 40, width: 48, height: 12 } }],
    },
  }]),
  [],
  'an enabled non-empty series must pass the completeness gate after its attached label is captured',
);

console.log('dashboard typography rendered-text tests passed');
