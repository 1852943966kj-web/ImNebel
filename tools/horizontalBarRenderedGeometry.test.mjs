import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

function intersect(left, right) {
  const x = Math.max(left.x, right.x);
  const y = Math.max(left.y, right.y);
  return {
    width: Math.max(0, Math.min(left.x + left.width, right.x + right.width) - x),
    height: Math.max(0, Math.min(left.y + left.height, right.y + right.height) - y),
  };
}

function assertNoOverlap(rects) {
  for (let left = 0; left < rects.length; left += 1) {
    for (let right = left + 1; right < rects.length; right += 1) {
      const overlap = intersect(rects[left], rects[right]);
      assert.equal(
        overlap.width * overlap.height <= 0.5,
        true,
        `labels must not overlap: ${JSON.stringify({ left: rects[left], right: rects[right], overlap })}`,
      );
    }
  }
}

const sampled = (r, g, b, a = 1) => ({ status: 'sampled', r, g, b, a });
const unknown = { status: 'unknown' };

const outdir = await mkdtemp(join(tmpdir(), 'bi-horizontal-rendered-'));
try {
  const outfile = join(outdir, 'horizontalBarLabelGeometry.mjs');
  await build({
    entryPoints: ['apps/shared/horizontalBarLabelGeometry.ts'],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });
  const labels = await import(pathToFileURL(outfile).href);

  const railMark = {
    seriesId: 'sales',
    rawIndex: 150,
    categoryIndex: 150,
    barRect: { x: 20, y: 20, width: 70, height: 10 },
    barHostSamples: [sampled(32, 32, 32), sampled(255, 255, 255, 0.82)],
  };
  const decision = labels.resolveHorizontalBarRenderedLabels({
    plotRect: { x: 20, y: 8, width: 120, height: 80 },
    marks: [railMark],
    labels: [
      {
        seriesId: 'sales',
        rawIndex: 150,
        text: '123456789',
        fontFamily: 'SimSun',
        fontSize: 11,
        measuredWidth: 66,
        measuredHeight: 12,
      },
    ],
    surfaceHostSamples: [sampled(255, 255, 255, 0.82)],
    themeTextCandidates: ['#1f2329', '#ffffff', '#000000'],
  });
  assert.equal(decision.items[0].key, 'sales:150');
  assert.equal(decision.items[0].placement, 'safe-rail');
  assert.equal(decision.rail.visible, true);
  assert.equal(decision.rail.scrollX, true);
  assert.equal(decision.rail.scrollY, false);
  assert.equal(decision.items[0].minimumContrast >= 4.5, true);
  assert.equal(intersect(decision.items[0].rect, railMark.barRect).width, 0);

  const edgeOccupied = labels.resolveHorizontalBarRenderedLabels({
    plotRect: { x: 20, y: 8, width: 120, height: 80 },
    marks: [{
      seriesId: 'edge',
      rawIndex: 0,
      categoryIndex: 0,
      value: 100,
      barRect: { x: 20, y: 20, width: 120, height: 10 },
      barHostSamples: [unknown],
    }],
    labels: [{
      seriesId: 'edge',
      rawIndex: 0,
      text: '60.5px-wide-label',
      fontFamily: 'SimSun',
      fontSize: 11,
      measuredWidth: 60.5,
      measuredHeight: 12,
    }],
    surfaceHostSamples: [unknown],
    themeTextCandidates: ['#1f2329', '#ffffff', '#000000'],
  });
  const [edgeLabel] = edgeOccupied.items;
  const edgeVisibleIntersection = intersect(edgeLabel.rect, edgeOccupied.rail.rect);
  assert.equal(edgeLabel.placement, 'safe-rail');
  assert.equal(
    edgeOccupied.rail.rect.width >= 44,
    true,
    `a normal horizontal-bar plot must provide an operable readable rail: ${JSON.stringify(edgeOccupied.rail)}`,
  );
  assert.equal(edgeLabel.rect.width, 60.5, 'rail label geometry must retain its measured content width');
  assert.equal(
    edgeVisibleIntersection.width >= Math.min(44, edgeLabel.rect.width),
    true,
    `the rail viewport must expose a readable part of the label: ${JSON.stringify({ edgeLabel, rail: edgeOccupied.rail })}`,
  );

  const unknownHost = labels.resolveHorizontalBarRenderedLabels({
    plotRect: { x: 0, y: 0, width: 200, height: 80 },
    marks: [{
      seriesId: 's1',
      rawIndex: 1,
      categoryIndex: 1,
      barRect: { x: 20, y: 10, width: 100, height: 16 },
      barHostSamples: [unknown],
    }],
    labels: [{
      seriesId: 's1',
      rawIndex: 1,
      text: 'unknown',
      fontFamily: 'SimSun',
      fontSize: 11,
      measuredWidth: 50,
      measuredHeight: 12,
    }],
    surfaceHostSamples: [unknown],
    themeTextCandidates: ['#1f2329', '#ffffff', '#000000'],
  });
  assert.equal(unknownHost.items[0].placement, 'safe-rail', 'unknown pixels must use the isolated rail');
  assert.equal(
    unknownHost.items[0].minimumContrast >= 4.5,
    true,
    `unknown pixels must get an owned readable rail background: ${JSON.stringify(unknownHost.items[0])}`,
  );
  assert.notEqual(
    unknownHost.rail.backgroundColor,
    'transparent',
    'unknown pixels must not rely on transparent rail text over an unmeasured surface',
  );

  const negative = labels.resolveHorizontalBarRenderedLabels({
    plotRect: { x: 0, y: 0, width: 160, height: 80 },
    marks: [{
      seriesId: 'loss',
      rawIndex: 4,
      categoryIndex: 4,
      value: -42,
      barRect: { x: 48, y: 24, width: 64, height: 14 },
      barHostSamples: [sampled(30, 88, 170)],
    }],
    labels: [{
      seriesId: 'loss',
      rawIndex: 4,
      text: '-42',
      fontFamily: 'SimSun',
      fontSize: 11,
      measuredWidth: 24,
      measuredHeight: 12,
    }],
    surfaceHostSamples: [sampled(255, 255, 255)],
    themeTextCandidates: ['#1f2329', '#ffffff', '#000000'],
  });
  assert.equal(negative.items[0].placement, 'outside-end');
  assert.equal(
    negative.items[0].rect.x + negative.items[0].rect.width <= 44,
    true,
    `negative bars must place outside labels at the signed negative end: ${JSON.stringify(negative.items[0])}`,
  );

  const closeBars = labels.resolveHorizontalBarRenderedLabels({
    plotRect: { x: 0, y: 0, width: 240, height: 80 },
    marks: [
      {
        seriesId: 'a',
        rawIndex: 1,
        categoryIndex: 1,
        value: 20,
        barRect: { x: 20, y: 20, width: 50, height: 10 },
        barHostSamples: [sampled(20, 120, 220)],
      },
      {
        seriesId: 'b',
        rawIndex: 2,
        categoryIndex: 2,
        value: 22,
        barRect: { x: 20, y: 25, width: 52, height: 10 },
        barHostSamples: [sampled(20, 120, 220)],
      },
    ],
    labels: [
      {
        seriesId: 'a',
        rawIndex: 1,
        text: '10000000',
        fontFamily: 'SimSun',
        fontSize: 11,
        measuredWidth: 76,
        measuredHeight: 12,
      },
      {
        seriesId: 'b',
        rawIndex: 2,
        text: '10000001',
        fontFamily: 'SimSun',
        fontSize: 11,
        measuredWidth: 76,
        measuredHeight: 12,
      },
    ],
    surfaceHostSamples: [sampled(255, 255, 255)],
    themeTextCandidates: ['#1f2329', '#ffffff', '#000000'],
  });
  assertNoOverlap(closeBars.items.filter((item) => item.placement !== 'safe-rail').map((item) => item.rect));
  assert.equal(
    closeBars.items.some((item) => item.placement === 'safe-rail'),
    true,
    `overlapping direct labels must degrade to safe rail instead of painting on top of each other: ${JSON.stringify(closeBars.items)}`,
  );

  const dense = labels.resolveHorizontalBarRenderedLabels({
    plotRect: { x: 0, y: 0, width: 100, height: 100 },
    marks: Array.from({ length: 5 }, (_, index) => ({
      seriesId: `s${index + 1}`,
      rawIndex: index,
      categoryIndex: 0,
      barRect: { x: 8, y: 46 + index, width: 32 + index, height: 2 },
      barHostSamples: [sampled(22, 88, 180, 0.35)],
    })),
    labels: Array.from({ length: 5 }, (_, index) => ({
      seriesId: `s${index + 1}`,
      rawIndex: index,
      text: `超长标签-${index + 1}-12345678901234567890`,
      fontFamily: 'SimSun',
      fontSize: 11,
      measuredWidth: 220,
      measuredHeight: 12,
    })),
    surfaceHostSamples: [sampled(255, 255, 255, 1)],
    themeTextCandidates: ['#1f2329', '#ffffff', '#000000'],
  });
  assert.equal(dense.items.length, 5);
  assert.equal(dense.items.every((item) => item.placement === 'safe-rail'), true);
  assert.equal(dense.rail.scrollX, true);
  assert.equal(dense.rail.scrollY, true);
  assertNoOverlap(dense.items.map((item) => item.rect));
  assert.equal(
    dense.items.every((item) => item.rect.x >= 0 && item.rect.y >= 0),
    true,
    'extreme labels must stay in rail coordinate space',
  );
} finally {
  await rm(outdir, { recursive: true, force: true });
}

console.log('horizontal bar rendered geometry tests passed');
