import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as threeSurfaceQa from './cartesianLabelCollisionThreeSurfaceQa.mjs';

const { validateThreeSurfaceLabelEvidence } = threeSurfaceQa;
const [realPageQaSource, threeSurfaceQaSource] = await Promise.all([
  readFile('tools/chartGeometryRealPageQa.mjs', 'utf8'),
  readFile('tools/cartesianLabelCollisionThreeSurfaceQa.mjs', 'utf8'),
]);
for (const fixtureName of [
  'separate-labels',
  'local-two-label-collision',
  'guide-required',
  'reference-dense-combo',
]) {
  assert.match(realPageQaSource, new RegExp(fixtureName), `${fixtureName} must be mounted by the real RuntimeChartRenderer harness`);
}
assert.match(
  threeSurfaceQaSource,
  /collisionFixtures/,
  'three-surface evidence must include the deterministic real-rendered collision fixtures',
);
assert.match(
  realPageQaSource,
  /data-surface\^="collision-"/,
  'real-page QA must locate every collision fixture for an element screenshot',
);
assert.match(
  realPageQaSource,
  /function collectRoutedGuideLines\(/,
  'real-page QA must collect solver-owned guide graphics separately from native TextGuideLine elements',
);
assert.match(
  realPageQaSource,
  /placement\.guide\.points\.length >= 2/,
  'real-page QA must classify both two-point and multi-segment solver guides as routed graphics',
);

assert.equal(
  typeof threeSurfaceQa.expectedVisibleFiniteLabelCount,
  'function',
  'three-surface QA must derive expected labels independently from visible finite series data',
);
assert.equal(
  threeSurfaceQa.expectedVisibleFiniteLabelCount({
    window: { startValue: 1, endValue: 3 },
    series: [
      { type: 'bar', label: { show: true }, data: [10, null, { value: 12 }, { value: 'not-a-number' }] },
      { type: 'line', label: { show: true }, data: [[0, 20], [1, null], [2, 30], [3, 40]] },
      { type: 'scatter', label: { show: true }, data: [1, 2, 3, 4] },
      { type: 'bar', label: { show: false }, data: [1, 2, 3, 4] },
    ],
  }),
  3,
  'the independent oracle must count only visible finite bar/line values whose labels are enabled',
);

assert.equal(
  typeof threeSurfaceQa.pointToRenderedRectDistance,
  'function',
  'three-surface QA must expose the rendered-mark attachment distance contract',
);
assert.equal(
  threeSurfaceQa.pointToRenderedRectDistance([7, 6], { x: 2, y: 3, width: 10, height: 8 }),
  0,
  'a guide endpoint inside the rendered datum mark is attached',
);
assert.equal(
  threeSurfaceQa.pointToRenderedRectDistance([14, 6], { x: 2, y: 3, width: 10, height: 8 }),
  2,
  'an endpoint outside the rendered datum mark reports its physical gap',
);
assert.equal(
  typeof threeSurfaceQa.routedGuideLabelId,
  'function',
  'three-surface QA must expose routed graphic ownership parsing',
);
assert.equal(threeSurfaceQa.routedGuideLabelId('dashboard-label-guide:s1:d24'), 's1:d24');
assert.equal(threeSurfaceQa.routedGuideLabelId('unrelated-graphic'), null);

const roles = ['dashboard-editor', 'analysis-editor', 'portal-dashboard'];
const counts = [21, 25, 84, 163];
const collisionFixtureNames = [
  'separate-labels',
  'local-two-label-collision',
  'guide-required',
  'reference-dense-combo',
];

function record(surfaceRole, categoryCount, overrides = {}) {
  const horizontal = categoryCount === 84;
  const visibleCount = horizontal ? 29 : Math.min(categoryCount, 6);
  return {
    surfaceRole,
    componentId: `component-${categoryCount}`,
    chartType: horizontal ? 'horizontalBar' : 'combo',
    sourceCategoryCount: categoryCount,
    seriesLengths: [categoryCount, categoryCount],
    logicalWidth: 480,
    logicalHeight: 374,
    windowPosition: 'initial',
    categoryWindow: {
      present: categoryCount > visibleCount,
      startValue: 0,
      endValue: visibleCount - 1,
      orient: horizontal ? 'vertical' : 'horizontal',
    },
    navigatorCount: categoryCount > visibleCount ? 1 : 0,
    labelLayoutApplicable: !horizontal,
    labelLayoutSignature: horizontal ? null : `layout-${categoryCount}`,
    labelLayoutComplete: horizontal ? null : true,
    labelCount: horizontal ? null : visibleCount * 2,
    expectedVisibleFiniteLabelCount: horizontal ? null : visibleCount * 2,
    renderedLabelCount: horizontal ? null : visibleCount * 2,
    labelOverlapCount: 0,
    horizontalDomLabelCount: horizontal ? visibleCount * 2 : 0,
    maximumVisibleCount: visibleCount,
    geometryMaximumVisibleCount: visibleCount,
    nextLargerWindowComplete: horizontal ? null : true,
    capacityLimitReason: 'viewport',
    capacityLimitSource: 'chartViewport.navigator.capacity.visibleCount',
    windowMaximal: true,
    guideByLabelId: horizontal ? {} : { 's1:d0': true },
    guides: horizontal ? [] : [{
      id: 's1:d0',
      anchorDistance: 0.25,
      labelEdgeDistance: 0.5,
      crossesOtherLabel: false,
    }],
    guideCrossingLabelCount: 0,
    unanchoredGuideCount: 0,
    routedGuideIds: horizontal ? [] : ['s1:d0'],
    expectedRoutedGuideIds: horizontal ? [] : ['s1:d0'],
    orphanRoutedGuideIds: [],
    duplicateRoutedGuideIds: [],
    missingRoutedGuideIds: [],
    nativeAndRoutedGuideIds: [],
    unexpectedMovedLabelIds: [],
    labelArtifactCount: 0,
    fontMismatchCount: 0,
    consoleErrors: [],
    pageErrors: [],
    http429Count: 0,
    ...overrides,
  };
}

const goodRecords = roles.flatMap((role) => counts.flatMap((count) => {
  const initial = record(role, count);
  if (!initial.categoryWindow.present) return [initial];
  const visibleCount = initial.categoryWindow.endValue - initial.categoryWindow.startValue + 1;
  const maximumStart = count - visibleCount;
  const positions = [
    ['initial', 0],
    ['middle', Math.floor(maximumStart / 2)],
    ['tail', maximumStart],
  ];
  return positions.map(([windowPosition, startValue]) => ({
    ...initial,
    windowPosition,
    categoryWindow: {
      ...initial.categoryWindow,
      startValue,
      endValue: startValue + visibleCount - 1,
    },
    labelLayoutSignature: initial.labelLayoutApplicable ? `layout-${count}-${startValue}` : null,
    guideByLabelId: initial.labelLayoutApplicable ? { [`s1:d${startValue}`]: true } : {},
    routedGuideIds: initial.labelLayoutApplicable ? [`s1:d${startValue}`] : [],
    expectedRoutedGuideIds: initial.labelLayoutApplicable ? [`s1:d${startValue}`] : [],
    guides: initial.labelLayoutApplicable ? [{
      id: `s1:d${startValue}`,
      anchorDistance: 0.25,
      labelEdgeDistance: 0.5,
      crossesOtherLabel: false,
    }] : [],
  }));
}));
const goodCollisionFixtures = roles.flatMap((surfaceRole) => collisionFixtureNames.map((fixtureName) => {
  const moved = fixtureName === 'separate-labels' ? [] : ['s1:d1'];
  const guided = fixtureName === 'guide-required' ? ['s1:d1'] : [];
  return {
    fixtureName,
    surfaceRole,
    surface: `collision-${fixtureName}-${surfaceRole}`,
    screenshot: `collision-${fixtureName}-${surfaceRole}.png`,
    logicalWidth: 720,
    logicalHeight: 320,
    labelLayoutSignature: `${fixtureName}-shared-signature`,
    labelCount: fixtureName === 'reference-dense-combo' ? 54 : 6,
    renderedLabelCount: fixtureName === 'reference-dense-combo' ? 54 : 6,
    labelOverlapCount: 0,
    guideCrossingLabelCount: 0,
    unanchoredGuideCount: 0,
    displacedLabelIds: moved,
    allowedMovedLabelIds: moved,
    guidedLabelIds: guided,
    guideCount: guided.length,
    unexpectedMovedLabelIds: [],
    missingRenderedLabelIds: [],
    orphanRoutedGuideIds: [],
    duplicateRoutedGuideIds: [],
    missingRoutedGuideIds: [],
    nativeAndRoutedGuideIds: [],
  };
}));
assert.deepEqual(validateThreeSurfaceLabelEvidence({
  records: goodRecords,
  collisionFixtures: goodCollisionFixtures,
  http429Count: 0,
}), []);

const missingTwoPointGuideClassification = goodRecords.map((item) => (
  item.surfaceRole === 'analysis-editor' && item.sourceCategoryCount === 25
    ? { ...item, routedGuideIds: [], expectedRoutedGuideIds: [] }
    : item
));
assert.ok(
  validateThreeSurfaceLabelEvidence({ records: missingTwoPointGuideClassification, http429Count: 0 })
    .some((message) => message.includes('shared guide placements')),
  'every shared guide placement, including a two-point route, must be classified as an expected routed graphic',
);

assert.ok(validateThreeSurfaceLabelEvidence({ records: goodRecords, collisionFixtures: [], http429Count: 0 })
  .some((message) => message.includes('separate-labels')));

const fixtureWithoutScreenshot = goodCollisionFixtures.map((item) => (
  item.fixtureName === 'guide-required' && item.surfaceRole === 'portal-dashboard'
    ? { ...item, screenshot: null }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({
  records: goodRecords,
  collisionFixtures: fixtureWithoutScreenshot,
  http429Count: 0,
}).some((message) => message.includes('fixture screenshot')));

const fixtureMovedRemoteLabel = goodCollisionFixtures.map((item) => (
  item.fixtureName === 'local-two-label-collision' && item.surfaceRole === 'portal-dashboard'
    ? { ...item, displacedLabelIds: [...item.displacedLabelIds, 's2:d4'] }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({
  records: goodRecords,
  collisionFixtures: fixtureMovedRemoteLabel,
  http429Count: 0,
}).some((message) => message.includes('allowed collision cluster')));

const fixtureParityMismatch = goodCollisionFixtures.map((item) => (
  item.fixtureName === 'reference-dense-combo' && item.surfaceRole === 'analysis-editor'
    ? { ...item, labelLayoutSignature: 'private-analysis-layout' }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({
  records: goodRecords,
  collisionFixtures: fixtureParityMismatch,
  http429Count: 0,
}).some((message) => message.includes('fixture parity')));

const incomplete = goodRecords.map((item) => (
  item.surfaceRole === 'portal-dashboard' && item.sourceCategoryCount === 163
    ? { ...item, labelLayoutComplete: false }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({ records: incomplete, http429Count: 0 })
  .some((message) => message.includes('labelLayoutComplete')));

const nonMaximal = goodRecords.map((item) => (
  item.surfaceRole === 'dashboard-editor' && item.sourceCategoryCount === 25
    ? { ...item, windowMaximal: false }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({ records: nonMaximal, http429Count: 0 })
  .some((message) => message.includes('windowMaximal')));

const selfCertifiedViewportLimit = goodRecords.map((item) => (
  item.surfaceRole === 'dashboard-editor' && item.sourceCategoryCount === 25
    ? { ...item, geometryMaximumVisibleCount: Number(item.maximumVisibleCount) + 1 }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({ records: selfCertifiedViewportLimit, http429Count: 0 })
  .some((message) => message.includes('viewport geometry maximum')));

const falseCollisionLimit = goodRecords.map((item) => (
  item.surfaceRole === 'analysis-editor' && item.sourceCategoryCount === 163
    ? { ...item, capacityLimitReason: 'collision', nextLargerWindowComplete: true }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({ records: falseCollisionLimit, http429Count: 0 })
  .some((message) => message.includes('collision limit')));

const truncated = goodRecords.map((item) => (
  item.surfaceRole === 'analysis-editor' && item.sourceCategoryCount === 21
    ? { ...item, seriesLengths: [20, 21] }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({ records: truncated, http429Count: 0 })
  .some((message) => message.includes('seriesLengths')));

const badGuide = goodRecords.map((item) => (
  item.surfaceRole === 'portal-dashboard' && item.sourceCategoryCount === 21
    ? {
        ...item,
        guides: [{ id: 's1:d0', anchorDistance: 4, labelEdgeDistance: 0.5, crossesOtherLabel: false }],
        unanchoredGuideCount: 1,
      }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({ records: badGuide, http429Count: 0 })
  .some((message) => message.includes('unanchoredGuideCount')));

const orphanRoutedGuide = goodRecords.map((item) => (
  item.surfaceRole === 'dashboard-editor' && item.sourceCategoryCount === 163
    ? {
        ...item,
        routedGuideIds: ['s1:d1'],
        expectedRoutedGuideIds: [],
        orphanRoutedGuideIds: ['s1:d1'],
      }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({ records: orphanRoutedGuide, http429Count: 0 })
  .some((message) => message.includes('orphanRoutedGuideIds')));

const duplicateRoutedGuide = goodRecords.map((item) => (
  item.surfaceRole === 'analysis-editor' && item.sourceCategoryCount === 163
    ? {
        ...item,
        routedGuideIds: ['s1:d1', 's1:d1'],
        expectedRoutedGuideIds: ['s1:d1'],
        duplicateRoutedGuideIds: ['s1:d1'],
      }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({ records: duplicateRoutedGuide, http429Count: 0 })
  .some((message) => message.includes('duplicateRoutedGuideIds')));

const missingRoutedGuide = goodRecords.map((item) => (
  item.surfaceRole === 'portal-dashboard' && item.sourceCategoryCount === 163
    ? {
        ...item,
        expectedRoutedGuideIds: ['s1:d1'],
        missingRoutedGuideIds: ['s1:d1'],
      }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({ records: missingRoutedGuide, http429Count: 0 })
  .some((message) => message.includes('missingRoutedGuideIds')));

const nativeAndRoutedGuide = goodRecords.map((item) => (
  item.surfaceRole === 'portal-dashboard' && item.sourceCategoryCount === 25
    ? { ...item, nativeAndRoutedGuideIds: ['s1:d0'] }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({ records: nativeAndRoutedGuide, http429Count: 0 })
  .some((message) => message.includes('nativeAndRoutedGuideIds')));

const selfCertifiedLabelCount = goodRecords.map((item) => (
  item.surfaceRole === 'dashboard-editor' && item.sourceCategoryCount === 21
    ? { ...item, expectedVisibleFiniteLabelCount: Number(item.labelCount) + 1 }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({ records: selfCertifiedLabelCount, http429Count: 0 })
  .some((message) => message.includes('expectedVisibleFiniteLabelCount')));

const mismatchedEqualSize = goodRecords.map((item) => (
  item.surfaceRole === 'portal-dashboard' && item.sourceCategoryCount === 163
    ? { ...item, labelLayoutSignature: 'private-portal-layout' }
    : item
));
assert.ok(validateThreeSurfaceLabelEvidence({ records: mismatchedEqualSize, http429Count: 0 })
  .some((message) => message.includes('同逻辑尺寸')));

assert.ok(validateThreeSurfaceLabelEvidence({ records: goodRecords, http429Count: 1 })
  .some((message) => message.includes('429')));

console.log('cartesianLabelCollisionThreeSurfaceQa tests passed');
