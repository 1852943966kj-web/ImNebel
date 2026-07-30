import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = resolve('.tmp-cartesian-label-collision-solver-test');
const outfile = resolve(outdir, 'solver.mjs');

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await build({
  entryPoints: [resolve('apps/shared/cartesianLabelCollisionSolver.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  buildCartesianLabelCandidates,
  cartesianLabelId,
  resolveCartesianLabelCollisions,
  resolveCartesianLabelWindowCapacity,
} = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);

const plotBounds = { x: 0, y: 0, width: 360, height: 220 };

function makeNode(overrides = {}) {
  return {
    id: cartesianLabelId(0, 0),
    seriesIndex: 0,
    sourceDataIndex: 0,
    categoryIndex: 0,
    markType: 'line',
    anchor: { x: 80, y: 140 },
    markBounds: { x: 76, y: 136, width: 8, height: 8 },
    preferredBounds: { x: 62, y: 112, width: 36, height: 14 },
    plotBounds,
    categoryBounds: { x: 40, y: 0, width: 80, height: 220 },
    fontSize: 11,
    color: '#1677ff',
    insideTextColor: '#ffffff',
    markColor: '#1677ff',
    ...overrides,
  };
}

function overlapArea(left, right) {
  const width = Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x);
  const height = Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y);
  return Math.max(0, width) * Math.max(0, height);
}

function pointOnBoundsEdge(point, bounds, tolerance = 0.001) {
  const withinX = point[0] >= bounds.x - tolerance
    && point[0] <= bounds.x + bounds.width + tolerance;
  const withinY = point[1] >= bounds.y - tolerance
    && point[1] <= bounds.y + bounds.height + tolerance;
  const onVertical = Math.abs(point[0] - bounds.x) <= tolerance
    || Math.abs(point[0] - (bounds.x + bounds.width)) <= tolerance;
  const onHorizontal = Math.abs(point[1] - bounds.y) <= tolerance
    || Math.abs(point[1] - (bounds.y + bounds.height)) <= tolerance;
  return withinX && withinY && (onVertical || onHorizontal);
}

function pointOnBoundsSideMidpoint(point, bounds, tolerance = 0.001) {
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  return [
    [centerX, bounds.y],
    [bounds.x + bounds.width, centerY],
    [centerX, bounds.y + bounds.height],
    [bounds.x, centerY],
  ].some(([x, y]) => (
    Math.abs(point[0] - x) <= tolerance
    && Math.abs(point[1] - y) <= tolerance
  ));
}

function expandedBounds(bounds, padding) {
  return {
    x: bounds.x - padding,
    y: bounds.y - padding,
    width: bounds.width + padding * 2,
    height: bounds.height + padding * 2,
  };
}

function orientation(left, middle, right) {
  return (middle.y - left.y) * (right.x - middle.x)
    - (middle.x - left.x) * (right.y - middle.y);
}

function pointOnSegment(point, start, end, tolerance = 0.001) {
  return point.x <= Math.max(start.x, end.x) + tolerance
    && point.x >= Math.min(start.x, end.x) - tolerance
    && point.y <= Math.max(start.y, end.y) + tolerance
    && point.y >= Math.min(start.y, end.y) - tolerance
    && Math.abs(orientation(start, point, end)) <= tolerance;
}

function segmentsIntersect(leftStart, leftEnd, rightStart, rightEnd) {
  const first = orientation(leftStart, leftEnd, rightStart);
  const second = orientation(leftStart, leftEnd, rightEnd);
  const third = orientation(rightStart, rightEnd, leftStart);
  const fourth = orientation(rightStart, rightEnd, leftEnd);
  if ((first > 0) !== (second > 0) && (third > 0) !== (fourth > 0)) return true;
  return (Math.abs(first) <= 0.001 && pointOnSegment(rightStart, leftStart, leftEnd))
    || (Math.abs(second) <= 0.001 && pointOnSegment(rightEnd, leftStart, leftEnd))
    || (Math.abs(third) <= 0.001 && pointOnSegment(leftStart, rightStart, rightEnd))
    || (Math.abs(fourth) <= 0.001 && pointOnSegment(leftEnd, rightStart, rightEnd));
}

function segmentIntersectsBounds(startTuple, endTuple, bounds) {
  const start = { x: startTuple[0], y: startTuple[1] };
  const end = { x: endTuple[0], y: endTuple[1] };
  const topLeft = { x: bounds.x, y: bounds.y };
  const topRight = { x: bounds.x + bounds.width, y: bounds.y };
  const bottomRight = { x: bounds.x + bounds.width, y: bounds.y + bounds.height };
  const bottomLeft = { x: bounds.x, y: bounds.y + bounds.height };
  return segmentsIntersect(start, end, topLeft, topRight)
    || segmentsIntersect(start, end, topRight, bottomRight)
    || segmentsIntersect(start, end, bottomRight, bottomLeft)
    || segmentsIntersect(start, end, bottomLeft, topLeft);
}

function guideIntersectsForeignLabel(guide, ownId, placements) {
  if (!guide) return false;
  return guide.points.slice(1).some((point, index) => (
    placements.some((placement) => (
      placement.id !== ownId
      && segmentIntersectsBounds(guide.points[index], point, placement.bounds)
    ))
  ));
}

const separateNodes = [
  makeNode(),
  makeNode({
    id: cartesianLabelId(1, 1),
    seriesIndex: 1,
    sourceDataIndex: 1,
    categoryIndex: 1,
    anchor: { x: 240, y: 90 },
    markBounds: { x: 236, y: 86, width: 8, height: 8 },
    preferredBounds: { x: 222, y: 62, width: 36, height: 14 },
    categoryBounds: { x: 200, y: 0, width: 80, height: 220 },
  }),
];
const separate = resolveCartesianLabelCollisions({ nodes: separateNodes });
assert.equal(separate.complete, true);
assert.equal(separate.overlapCount, 0);
assert.equal(separate.guideCount, 0);
assert.deepEqual(
  separate.placements.map((item) => item.bounds),
  separateNodes.map((item) => item.preferredBounds),
  'labels without actual collisions must remain at their preferred bounds',
);
assert.equal(
  separate.placements.every((item) => item.candidate === 'preferred' && !item.displacedByCollision),
  true,
);

const collisionNodes = [
  makeNode({ id: cartesianLabelId(0, 0) }),
  makeNode({
    id: cartesianLabelId(1, 0),
    seriesIndex: 1,
    color: '#fa8c16',
    markColor: '#fa8c16',
  }),
  makeNode({
    id: cartesianLabelId(2, 2),
    seriesIndex: 2,
    sourceDataIndex: 2,
    categoryIndex: 2,
    anchor: { x: 286, y: 72 },
    markBounds: { x: 282, y: 68, width: 8, height: 8 },
    preferredBounds: { x: 268, y: 42, width: 36, height: 14 },
    categoryBounds: { x: 250, y: 0, width: 72, height: 220 },
    color: '#52c41a',
    markColor: '#52c41a',
  }),
];
const collision = resolveCartesianLabelCollisions({ nodes: collisionNodes });
const remotePlacement = collision.placements.find((item) => item.id === collisionNodes[2].id);
assert.equal(collision.complete, true);
assert.equal(collision.overlapCount, 0);
assert.deepEqual(remotePlacement?.bounds, collisionNodes[2].preferredBounds);
assert.equal(remotePlacement?.candidate, 'preferred');
assert.equal(remotePlacement?.guide, null);
assert.equal(
  collision.placements.filter((item) => item.displacedByCollision).length,
  1,
  'only one label in the two-label collision cluster should move',
);
assert.equal(
  collision.placements.find((item) => item.displacedByCollision)?.guide,
  null,
  'a minimal local displacement that remains associated with the mark must not add a guide',
);
assert.equal(
  overlapArea(collision.placements[0].bounds, collision.placements[1].bounds),
  0,
);

const reversedCollision = resolveCartesianLabelCollisions({ nodes: [...collisionNodes].reverse() });
assert.equal(reversedCollision.signature, collision.signature, 'input order must not change layout');

const crowdedNodes = Array.from({ length: 6 }, (_, index) => makeNode({
  id: cartesianLabelId(index, 0),
  seriesIndex: index,
  color: ['#1677ff', '#fa8c16', '#52c41a', '#722ed1', '#eb2f96', '#13c2c2'][index],
  markColor: ['#1677ff', '#fa8c16', '#52c41a', '#722ed1', '#eb2f96', '#13c2c2'][index],
  categoryBounds: { x: 52, y: 0, width: 56, height: 220 },
}));
const crowded = resolveCartesianLabelCollisions({ nodes: crowdedNodes });
assert.equal(crowded.complete, true);
assert.equal(crowded.overlapCount, 0);
assert.equal(crowded.guideCount > 0, true, 'a label moved outside its local association must get a guide');
assert.equal(crowded.guideCrossingCount, 0);
assert.equal(
  crowded.placements.some((placement) => (
    guideIntersectsForeignLabel(placement.guide, placement.id, crowded.placements)
  )),
  false,
  'no guide may cross another label body',
);
for (const placement of crowded.placements.filter((item) => item.guide)) {
  const node = crowdedNodes.find((item) => item.id === placement.id);
  const points = placement.guide.points;
  assert.deepEqual(points[0], [node.anchor.x, node.anchor.y]);
  assert.equal(pointOnBoundsEdge(points.at(-1), placement.bounds), true);
  assert.equal(
    pointOnBoundsSideMidpoint(points.at(-1), placement.bounds),
    true,
    'guide routing must model the side midpoint that ECharts renders for Cartesian labels',
  );
  assert.equal(placement.guide.color, node.color);
}

const topClampedFullWidth = resolveCartesianLabelCollisions({
  nodes: Array.from({ length: 3 }, (_, seriesIndex) => makeNode({
    id: cartesianLabelId(seriesIndex, 12),
    seriesIndex,
    sourceDataIndex: 12,
    anchor: { x: 20, y: 8 + seriesIndex },
    markBounds: { x: 16, y: 4 + seriesIndex, width: 8, height: 8 },
    preferredBounds: { x: 0.5, y: 0, width: 39, height: 9.8 },
    plotBounds: { x: 0, y: 0, width: 40, height: 44 },
    categoryBounds: { x: 0, y: 0, width: 40, height: 44 },
    fontSize: 9.8,
  })),
});
assert.equal(
  topClampedFullWidth.complete,
  true,
  `full-width top labels must use available vertical space: ${JSON.stringify(topClampedFullWidth)}`,
);
assert.equal(topClampedFullWidth.overlapCount, 0);
assert.equal(new Set(topClampedFullWidth.placements.map((item) => item.bounds.y)).size, 3);
const topClampedGuide = topClampedFullWidth.placements.find((item) => item.guide);
assert.equal(topClampedGuide?.guide?.points.length, 3, 'a blocked direct guide must use one elbow');
assert.equal(
  guideIntersectsForeignLabel(
    topClampedGuide?.guide,
    topClampedGuide?.id,
    topClampedFullWidth.placements,
  ),
  false,
  'the elbow guide must route around the other full-width labels',
);

const compactComboBrowserNodes = [
  makeNode({
    id: cartesianLabelId(0, 0),
    seriesIndex: 0,
    anchor: { x: 80, y: 30 },
    markBounds: { x: 76, y: 26, width: 8, height: 8 },
    preferredBounds: { x: 65.2, y: 17.49, width: 61.38, height: 11 },
    plotBounds: { x: 65.2, y: 6.49, width: 91.6, height: 66.53 },
    categoryBounds: { x: 65.2, y: 6.49, width: 91.6, height: 66.53 },
  }),
  makeNode({
    id: cartesianLabelId(1, 0),
    seriesIndex: 1,
    anchor: { x: 129, y: 51 },
    markBounds: { x: 125, y: 47, width: 8, height: 8 },
    preferredBounds: { x: 100.92, y: 38.632, width: 55.88, height: 11 },
    plotBounds: { x: 65.2, y: 6.49, width: 91.6, height: 66.53 },
    categoryBounds: { x: 65.2, y: 6.49, width: 91.6, height: 66.53 },
  }),
  makeNode({
    id: cartesianLabelId(2, 0),
    seriesIndex: 2,
    anchor: { x: 100, y: 46 },
    markBounds: { x: 96, y: 42, width: 8, height: 8 },
    preferredBounds: { x: 80.31, y: 18.334, width: 39.38, height: 11 },
    plotBounds: { x: 65.2, y: 6.49, width: 91.6, height: 66.53 },
    categoryBounds: { x: 65.2, y: 6.49, width: 91.6, height: 66.53 },
  }),
];
const compactComboBrowserLayout = resolveCartesianLabelCollisions({
  nodes: compactComboBrowserNodes,
});
assert.equal(
  compactComboBrowserLayout.complete,
  true,
  `bounded compact combo candidates contain a complete solution: ${JSON.stringify(compactComboBrowserLayout)}`,
);
assert.equal(compactComboBrowserLayout.overlapCount, 0);
assert.equal(compactComboBrowserLayout.guideCrossingCount, 0);

const boundaryNodes = [
  makeNode({
    id: cartesianLabelId(0, 3),
    sourceDataIndex: 3,
    anchor: { x: 8, y: 18 },
    markBounds: { x: 4, y: 14, width: 8, height: 8 },
    preferredBounds: { x: -12, y: -5, width: 40, height: 14 },
    categoryBounds: { x: 0, y: 0, width: 48, height: 220 },
  }),
  makeNode({
    id: cartesianLabelId(1, 3),
    seriesIndex: 1,
    sourceDataIndex: 3,
    anchor: { x: 8, y: 18 },
    markBounds: { x: 4, y: 14, width: 8, height: 8 },
    preferredBounds: { x: -10, y: -3, width: 40, height: 14 },
    categoryBounds: { x: 0, y: 0, width: 48, height: 220 },
  }),
];
const boundary = resolveCartesianLabelCollisions({ nodes: boundaryNodes });
assert.equal(boundary.complete, true);
for (const placement of boundary.placements) {
  assert.equal(placement.bounds.x >= plotBounds.x, true);
  assert.equal(placement.bounds.y >= plotBounds.y, true);
  assert.equal(placement.bounds.x + placement.bounds.width <= plotBounds.x + plotBounds.width, true);
  assert.equal(placement.bounds.y + placement.bounds.height <= plotBounds.y + plotBounds.height, true);
}

const independentBoundaryNodes = [
  makeNode({
    id: 'n0',
    sourceDataIndex: 646,
    anchor: { x: 55, y: 90 },
    markBounds: { x: 52, y: 87, width: 6, height: 6 },
    preferredBounds: { x: -2, y: -3, width: 18, height: 18 },
    plotBounds: { x: 0, y: 0, width: 180, height: 140 },
    categoryBounds: { x: 0, y: 0, width: 180, height: 140 },
    fontSize: 19,
  }),
  makeNode({
    id: 'n1',
    seriesIndex: 1,
    sourceDataIndex: 646,
    anchor: { x: 10, y: 119 },
    markBounds: { x: 7, y: 116, width: 6, height: 6 },
    preferredBounds: { x: -1, y: 29, width: 18, height: 10 },
    plotBounds: { x: 0, y: 0, width: 180, height: 140 },
    categoryBounds: { x: 0, y: 0, width: 180, height: 140 },
    fontSize: 18,
  }),
];
assert.equal(
  overlapArea(independentBoundaryNodes[0].preferredBounds, independentBoundaryNodes[1].preferredBounds),
  0,
  'the regression requires two separate preferred-position components',
);
const independentBoundary = resolveCartesianLabelCollisions({ nodes: independentBoundaryNodes });
assert.equal(
  independentBoundary.complete,
  false,
  'out-of-bounds preferred input is an upstream geometry failure, not a label collision',
);
assert.deepEqual(
  independentBoundary.placements.map(({ id, candidate, bounds, displacedByCollision, guide }) => ({
    id,
    candidate,
    bounds,
    displacedByCollision,
    guide,
  })),
  independentBoundaryNodes.map(({ id, preferredBounds }) => ({
    id,
    candidate: 'preferred',
    bounds: preferredBounds,
    displacedByCollision: false,
    guide: null,
  })),
  'separate labels must remain preferred even when an upstream preferred bound is invalid',
);

const barNode = makeNode({
  id: cartesianLabelId(0, 4),
  sourceDataIndex: 4,
  markType: 'bar',
  anchor: { x: 160, y: 72 },
  markBounds: { x: 136, y: 72, width: 48, height: 120 },
  preferredBounds: { x: 142, y: 52, width: 36, height: 14 },
  categoryBounds: { x: 120, y: 0, width: 80, height: 220 },
  color: '#ffffff',
  insideTextColor: '#ffffff',
  markColor: '#003a8c',
});
const barCandidates = buildCartesianLabelCandidates(barNode);
assert.equal(barCandidates.some((item) => item.name === 'inside-end'), true);
const lowContrastCandidates = buildCartesianLabelCandidates({
  ...barNode,
  markColor: '#f5f5f5',
});
assert.equal(lowContrastCandidates.some((item) => item.name === 'inside-end'), false);

const transparentCandidates = buildCartesianLabelCandidates({
  ...barNode,
  markColor: 'rgba(0, 0, 0, 0.05)',
});
assert.equal(
  transparentCandidates.some((item) => item.name === 'inside-end'),
  false,
  'transparent fills without a compositing background must not qualify as high contrast',
);
const opaqueRgbaCandidates = buildCartesianLabelCandidates({
  ...barNode,
  markColor: 'rgba(0, 0, 0, 1)',
});
assert.equal(opaqueRgbaCandidates.some((item) => item.name === 'inside-end'), true);

const barCollision = resolveCartesianLabelCollisions({
  nodes: [
    makeNode({
      id: cartesianLabelId(0, 4),
      sourceDataIndex: 4,
      preferredBounds: barNode.preferredBounds,
      anchor: { x: 160, y: 60 },
      markBounds: { x: 156, y: 56, width: 8, height: 8 },
      categoryBounds: barNode.categoryBounds,
    }),
    { ...barNode, id: cartesianLabelId(1, 4), seriesIndex: 1 },
  ],
});
assert.equal(
  barCollision.placements.find((item) => item.id === cartesianLabelId(1, 4))?.candidate,
  'inside-end',
  'a colliding bar label should use its readable in-bar candidate before a distant rail',
);

const negativeBar = {
  ...barNode,
  id: cartesianLabelId(0, 5),
  sourceDataIndex: 5,
  anchor: { x: 160, y: 192 },
};
const negativeCandidates = buildCartesianLabelCandidates(negativeBar);
const negativeOutside = negativeCandidates.find((item) => item.name === 'outside-end');
const negativeInside = negativeCandidates.find((item) => item.name === 'inside-end');
assert.equal(negativeOutside.bounds.y >= negativeBar.markBounds.y + negativeBar.markBounds.height, true);
assert.equal(
  negativeInside.bounds.y + negativeInside.bounds.height
    <= negativeBar.markBounds.y + negativeBar.markBounds.height,
  true,
);
assert.equal(
  negativeInside.bounds.y > negativeBar.markBounds.y + negativeBar.markBounds.height / 2,
  true,
  'negative in-bar labels must attach to the lower value end',
);

const foreignMarkNodes = [
  makeNode({
    id: cartesianLabelId(0, 6),
    sourceDataIndex: 6,
    anchor: { x: 120, y: 142 },
    markBounds: { x: 116, y: 138, width: 8, height: 8 },
    preferredBounds: { x: 100, y: 100, width: 40, height: 14 },
    categoryBounds: { x: 80, y: 0, width: 80, height: 220 },
  }),
  makeNode({
    id: cartesianLabelId(1, 7),
    seriesIndex: 1,
    sourceDataIndex: 7,
    categoryIndex: 1,
    anchor: { x: 116, y: 108 },
    markBounds: { x: 112, y: 104, width: 8, height: 8 },
    preferredBounds: { x: 220, y: 32, width: 40, height: 14 },
    categoryBounds: { x: 200, y: 0, width: 80, height: 220 },
  }),
];
const foreignMark = resolveCartesianLabelCollisions({ nodes: foreignMarkNodes });
const foreignPlacement = foreignMark.placements.find((item) => item.id === foreignMarkNodes[0].id);
assert.deepEqual(foreignPlacement.bounds, foreignMarkNodes[0].preferredBounds);
assert.equal(foreignPlacement.candidate, 'preferred');
assert.equal(foreignPlacement.displacedByCollision, false);
assert.equal(foreignPlacement.guide, null);

const unavoidableForeignMark = resolveCartesianLabelCollisions({
  nodes: [
    makeNode({
      id: 'covered-label',
      preferredBounds: { x: 24, y: 24, width: 40, height: 14 },
      anchor: { x: 44, y: 52 },
      markBounds: { x: 40, y: 48, width: 8, height: 8 },
    }),
    makeNode({
      id: 'covering-series',
      seriesIndex: 1,
      preferredBounds: { x: 280, y: 180, width: 40, height: 14 },
      anchor: { x: 300, y: 208 },
      markBounds: { x: 0, y: 0, width: 360, height: 220 },
      categoryBounds: { x: 240, y: 0, width: 120, height: 220 },
    }),
  ],
});
assert.equal(unavoidableForeignMark.overlapCount, 0);
assert.equal(
  unavoidableForeignMark.complete,
  true,
  'unavoidable mark coverage may affect candidate score but must not invalidate a readable label window',
);

const mixedFontCases = [];
for (const xOffset of [0, 6, 12, 18]) {
  for (const yOffset of [0, 5, 10, 15]) {
    const nodes = [
      makeNode({
        id: cartesianLabelId(0, 8),
        sourceDataIndex: 8,
        fontSize: 40,
        preferredBounds: { x: 120, y: 70, width: 72, height: 28 },
        anchor: { x: 156, y: 118 },
        markBounds: { x: 152, y: 114, width: 8, height: 8 },
        categoryBounds: { x: 72, y: 0, width: 168, height: 220 },
      }),
      makeNode({
        id: cartesianLabelId(1, 8),
        seriesIndex: 1,
        sourceDataIndex: 8,
        fontSize: 5,
        preferredBounds: { x: 120 + xOffset, y: 70 + yOffset, width: 24, height: 8 },
        anchor: { x: 132 + xOffset, y: 98 + yOffset },
        markBounds: { x: 128 + xOffset, y: 94 + yOffset, width: 8, height: 8 },
        categoryBounds: { x: 72, y: 0, width: 168, height: 220 },
      }),
    ];
    const maximumPadding = Math.max(...nodes.map((item) => Math.max(1, item.fontSize * 0.18)));
    const candidates = nodes.map(buildCartesianLabelCandidates);
    const hasCompleteCandidatePair = candidates[0].some((left) => (
      candidates[1].some((right) => overlapArea(
        expandedBounds(left.bounds, maximumPadding),
        expandedBounds(right.bounds, maximumPadding),
      ) === 0)
    ));
    const result = resolveCartesianLabelCollisions({ nodes });
    if (hasCompleteCandidatePair && !result.complete) {
      mixedFontCases.push({ xOffset, yOffset, result });
    }
  }
}
assert.deepEqual(
  mixedFontCases,
  [],
  'mixed font sizes must use the same maximum pair padding during search and final validation',
);

function capacityNodes(categoryCount, seriesCount, dense) {
  return ({ startValue, endValue }) => {
    const visibleCount = Math.max(1, endValue - startValue + 1);
    const slotWidth = 480 / visibleCount;
    const nodes = [];
    for (let sourceDataIndex = startValue; sourceDataIndex <= endValue; sourceDataIndex += 1) {
      const slotIndex = sourceDataIndex - startValue;
      const centerX = (slotIndex + 0.5) * slotWidth;
      for (let seriesIndex = 0; seriesIndex < seriesCount; seriesIndex += 1) {
        const centerY = dense ? 72 + seriesIndex * 2 : 36 + seriesIndex * 48;
        nodes.push(makeNode({
          id: cartesianLabelId(seriesIndex, sourceDataIndex),
          seriesIndex,
          sourceDataIndex,
          categoryIndex: sourceDataIndex,
          anchor: { x: centerX, y: centerY + 24 },
          markBounds: { x: centerX - 4, y: centerY + 20, width: 8, height: 8 },
          preferredBounds: { x: centerX - 22, y: centerY, width: 44, height: 12 },
          plotBounds: { x: 0, y: 0, width: 480, height: 220 },
          categoryBounds: { x: slotIndex * slotWidth, y: 0, width: slotWidth, height: 220 },
        }));
      }
    }
    return nodes;
  };
}

for (const categoryCount of [21, 25, 84, 163]) {
  const initialMaximumVisibleCount = Math.min(categoryCount, 24);
  const denseBuildNodes = capacityNodes(categoryCount, 3, true);
  const sparseBuildNodes = capacityNodes(categoryCount, 3, false);
  const denseCapacity = resolveCartesianLabelWindowCapacity({
    categoryCount,
    initialMaximumVisibleCount,
    buildNodes: denseBuildNodes,
  });
  const sparseCapacity = resolveCartesianLabelWindowCapacity({
    categoryCount,
    initialMaximumVisibleCount,
    buildNodes: sparseBuildNodes,
  });
  assert.equal(denseCapacity.currentWindow.complete, true, `${categoryCount} dense current window`);
  assert.equal(denseCapacity.currentWindow.overlapCount, 0, `${categoryCount} dense overlap`);
  assert.equal(
    denseCapacity.visibleCount === categoryCount || denseCapacity.nextLargerWindowComplete === false,
    true,
    `${categoryCount} dense window must be maximal`,
  );
  assert.equal(sparseCapacity.currentWindow.complete, true, `${categoryCount} sparse current window`);
  assert.equal(sparseCapacity.visibleCount >= denseCapacity.visibleCount, true);
}

const heterogeneousWindowBuildNodes = ({ startValue, endValue }) => {
  const visibleCount = Math.max(1, endValue - startValue + 1);
  const slotWidth = 100 / visibleCount;
  return Array.from({ length: visibleCount }, (_unused, renderIndex) => {
    const sourceDataIndex = startValue + renderIndex;
    const centerX = (renderIndex + 0.5) * slotWidth;
    const wideTailLabel = sourceDataIndex >= 2;
    const width = wideTailLabel ? 90 : 20;
    return makeNode({
      id: cartesianLabelId(0, sourceDataIndex),
      sourceDataIndex,
      categoryIndex: sourceDataIndex,
      anchor: { x: centerX, y: 48 },
      markBounds: { x: centerX - 3, y: 45, width: 6, height: 6 },
      preferredBounds: { x: centerX - width / 2, y: 10, width, height: 40 },
      plotBounds: { x: 0, y: 0, width: 100, height: 60 },
      categoryBounds: { x: renderIndex * slotWidth, y: 0, width: slotWidth, height: 60 },
    });
  });
};
const heterogeneousCapacity = resolveCartesianLabelWindowCapacity({
  categoryCount: 4,
  initialMaximumVisibleCount: 2,
  buildNodes: heterogeneousWindowBuildNodes,
});
assert.equal(
  heterogeneousCapacity.visibleCount,
  1,
  'capacity must reject a span when a later contiguous window cannot complete',
);
assert.equal(heterogeneousCapacity.currentWindow.complete, true);

const subpixelWindowBuildNodes = ({ startValue, endValue }) => {
  const visibleCount = Math.max(1, endValue - startValue + 1);
  const collisionPadding = 11 * 0.18;
  const secondLabelX = 10 + collisionPadding * 2 - (startValue > 0 ? 0.5e-6 : 0);
  const plotWidth = secondLabelX + 10;
  return Array.from({ length: visibleCount }, (_unused, renderIndex) => {
    const sourceDataIndex = startValue + renderIndex;
    const x = renderIndex === 0 ? 0 : secondLabelX;
    return makeNode({
      id: cartesianLabelId(0, sourceDataIndex),
      sourceDataIndex,
      categoryIndex: sourceDataIndex,
      anchor: { x: x + 5, y: 6 },
      markBounds: { x: x + 4.5, y: 5.5, width: 1, height: 1 },
      preferredBounds: { x, y: 0, width: 10, height: 12 },
      plotBounds: { x: 0, y: 0, width: plotWidth, height: 12 },
      categoryBounds: { x, y: 0, width: 10, height: 12 },
    });
  });
};
const subpixelWindowCapacity = resolveCartesianLabelWindowCapacity({
  categoryCount: 3,
  initialMaximumVisibleCount: 2,
  buildNodes: subpixelWindowBuildNodes,
});
const subpixelSeparateWindow = resolveCartesianLabelCollisions({
  nodes: subpixelWindowBuildNodes({ startValue: 0, endValue: 1 }),
});
const subpixelCollidingWindow = resolveCartesianLabelCollisions({
  nodes: subpixelWindowBuildNodes({ startValue: 1, endValue: 2 }),
});
assert.equal(subpixelSeparateWindow.complete, true);
assert.equal(subpixelCollidingWindow.complete, false);
assert.equal(
  subpixelWindowCapacity.visibleCount,
  1,
  'subpixel geometry differences that change collision completion must not reuse another window feasibility',
);

const geometryCappedBuildNodes = capacityNodes(3, 1, false);
const geometryCappedCapacity = resolveCartesianLabelWindowCapacity({
  categoryCount: 3,
  initialMaximumVisibleCount: 2,
  buildNodes: geometryCappedBuildNodes,
});
assert.equal(geometryCappedCapacity.visibleCount, 2, 'geometry remains the visible-count upper bound');
assert.equal(
  geometryCappedCapacity.nextLargerWindowComplete,
  true,
  'nextLargerWindowComplete must report the real solve result beyond the geometry cap',
);

const categoryPartitionNodes = (separateCategories, sourceDataIndex) => Array.from(
  { length: 3 },
  (_unused, seriesIndex) => makeNode({
    id: cartesianLabelId(seriesIndex, sourceDataIndex),
    seriesIndex,
    sourceDataIndex,
    categoryIndex: separateCategories ? seriesIndex : sourceDataIndex,
    anchor: { x: 20, y: 8 + seriesIndex },
    markBounds: { x: 16, y: 4 + seriesIndex, width: 8, height: 8 },
    preferredBounds: { x: 0.5, y: 0, width: 39, height: 9.8 },
    plotBounds: { x: 0, y: 0, width: 40, height: 44 },
    categoryBounds: { x: 0, y: 0, width: 40, height: 44 },
    fontSize: 9.8,
  }),
);
const sharedCategoryPartition = resolveCartesianLabelCollisions({
  nodes: categoryPartitionNodes(false, 0),
});
const separateCategoryPartition = resolveCartesianLabelCollisions({
  nodes: categoryPartitionNodes(true, 1),
});
assert.equal(sharedCategoryPartition.complete, true, 'shared category partition fixture must be solvable');
assert.equal(separateCategoryPartition.complete, false, 'separate category partition fixture must be unsolvable');
const partitionAwareCapacity = resolveCartesianLabelWindowCapacity({
  categoryCount: 3,
  initialMaximumVisibleCount: 2,
  buildNodes: ({ startValue, endValue }) => (
    endValue - startValue + 1 === 1
      ? [makeNode({
          id: cartesianLabelId(0, startValue),
          sourceDataIndex: startValue,
          categoryIndex: startValue,
        })]
      : categoryPartitionNodes(startValue > 0, startValue)
  ),
});
assert.equal(
  partitionAwareCapacity.visibleCount,
  1,
  'physically identical windows with different category partitions must not share feasibility',
);

let mutableWindowDense = false;
const mutableWindowBuilder = () => (
  mutableWindowDense
    ? Array.from({ length: 8 }, (_unused, seriesIndex) => makeNode({
        id: cartesianLabelId(seriesIndex, 0),
        seriesIndex,
        sourceDataIndex: 0,
        categoryIndex: 0,
        anchor: { x: 20, y: 8 + seriesIndex },
        markBounds: { x: 16, y: 4 + seriesIndex, width: 8, height: 8 },
        preferredBounds: { x: 0.5, y: 0, width: 39, height: 9.8 },
        plotBounds: { x: 0, y: 0, width: 40, height: 44 },
        categoryBounds: { x: 0, y: 0, width: 40, height: 44 },
        fontSize: 9.8,
      }))
    : [makeNode({ id: cartesianLabelId(0, 0), sourceDataIndex: 0, categoryIndex: 0 })]
);
const sparseMutableCapacity = resolveCartesianLabelWindowCapacity({
  categoryCount: 1,
  initialMaximumVisibleCount: 1,
  buildNodes: mutableWindowBuilder,
});
mutableWindowDense = true;
const denseMutableDirect = resolveCartesianLabelCollisions({ nodes: mutableWindowBuilder() });
const denseMutableCapacity = resolveCartesianLabelWindowCapacity({
  categoryCount: 1,
  initialMaximumVisibleCount: 1,
  buildNodes: mutableWindowBuilder,
});
assert.equal(sparseMutableCapacity.currentWindow.complete, true);
assert.equal(denseMutableDirect.complete, false, 'mutated dense fixture must be unsolvable');
assert.equal(
  denseMutableCapacity.currentWindow.complete,
  false,
  'capacity cache must not return stale results when a stable builder closure changes data',
);

const performanceBuildNodes = capacityNodes(163, 3, true);
const performanceCacheSignature = 'capacity-fixture:163:3:dense:480x220:v1';
const coldStartedAt = performance.now();
const coldCapacity = resolveCartesianLabelWindowCapacity({
  categoryCount: 163,
  initialMaximumVisibleCount: 24,
  buildNodes: performanceBuildNodes,
  cacheSignature: performanceCacheSignature,
});
const coldDurationMs = performance.now() - coldStartedAt;
const cachedStartedAt = performance.now();
const cachedCapacity = resolveCartesianLabelWindowCapacity({
  categoryCount: 163,
  initialMaximumVisibleCount: 24,
  buildNodes: performanceBuildNodes,
  cacheSignature: performanceCacheSignature,
});
const cachedDurationMs = performance.now() - cachedStartedAt;
const windowsCiPerformanceMultiplier = process.platform === 'win32' ? 2 : 1;
const coldPerformanceBudgetMs = 80 * windowsCiPerformanceMultiplier;
const cachedPerformanceBudgetMs = 5 * windowsCiPerformanceMultiplier;
assert.equal(cachedCapacity.visibleCount, coldCapacity.visibleCount);
assert.equal(cachedCapacity.currentWindow.signature, coldCapacity.currentWindow.signature);
assert.equal(
  coldDurationMs < coldPerformanceBudgetMs,
  true,
  `cold capacity took ${coldDurationMs.toFixed(2)}ms (budget ${coldPerformanceBudgetMs}ms) at visibleCount=${coldCapacity.visibleCount}`,
);
assert.equal(
  cachedDurationMs < cachedPerformanceBudgetMs,
  true,
  `cached capacity took ${cachedDurationMs.toFixed(2)}ms (budget ${cachedPerformanceBudgetMs}ms)`,
);

const shiftedWindowBuilder = capacityNodes(163, 3, true);
let shiftedWindowBuildCalls = 0;
const countedShiftedWindowBuilder = (window) => {
  shiftedWindowBuildCalls += 1;
  return shiftedWindowBuilder(window);
};
const shiftedWindowCacheSignature = 'capacity-fixture:163:3:dense:480x220:shifted-window-v1';
const initialShiftedCapacity = resolveCartesianLabelWindowCapacity({
  categoryCount: 163,
  initialMaximumVisibleCount: 24,
  requestedWindow: { startValue: 0, endValue: 23 },
  buildNodes: countedShiftedWindowBuilder,
  cacheSignature: shiftedWindowCacheSignature,
});
shiftedWindowBuildCalls = 0;
const tailShiftedCapacity = resolveCartesianLabelWindowCapacity({
  categoryCount: 163,
  initialMaximumVisibleCount: 24,
  requestedWindow: { startValue: 139, endValue: 162 },
  buildNodes: countedShiftedWindowBuilder,
  cacheSignature: shiftedWindowCacheSignature,
});
assert.equal(tailShiftedCapacity.visibleCount, initialShiftedCapacity.visibleCount, '首窗与尾窗必须复用同一全局最大容量');
assert.equal(
  Math.max(...tailShiftedCapacity.currentWindow.placements.map((placement) => Number(placement.id.match(/:d(\d+)$/)?.[1] || -1))),
  162,
  '热缓存仍必须针对尾窗重算当前 placement，不能返回首窗结果',
);
assert.equal(
  shiftedWindowBuildCalls <= 2,
  true,
  `切换尾窗只能构建当前窗口，不得重新扫描全部连续窗口，实际调用 ${shiftedWindowBuildCalls} 次`,
);

await rm(outdir, { recursive: true, force: true });
console.log('cartesian label collision solver tests passed');
