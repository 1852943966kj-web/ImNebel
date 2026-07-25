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
