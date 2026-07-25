import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

function rect(x, y, width, height) {
  return {
    x,
    y,
    width,
    height,
    clone() {
      return rect(this.x, this.y, this.width, this.height);
    },
    applyTransform(transform) {
      const left = this.x * transform[0] + this.y * transform[2] + transform[4];
      const top = this.x * transform[1] + this.y * transform[3] + transform[5];
      this.x = left;
      this.y = top;
      this.width *= transform[0] || 1;
      this.height *= transform[3] || 1;
      return this;
    },
  };
}

function chartStub({ canvasContext } = {}) {
  const graphicByRenderIndex = new Map([
    [0, {
      ignore: false,
      transform: [2, 0, 0, 1, 4, 6],
      getBoundingRect: () => rect(10, 12, 48, 12),
    }],
    [1, {
      ignore: true,
      transform: [1, 0, 0, 1, 0, 0],
      getBoundingRect: () => rect(5, 5, 20, 10),
    }],
  ]);
  const data = {
    count: () => 2,
    getRawIndex: (renderIndex) => renderIndex + 150,
    getItemGraphicEl: (renderIndex) => graphicByRenderIndex.get(renderIndex),
  };
  return {
    getModel: () => ({
      getSeriesById: (seriesId) => seriesId === 'sales' ? { id: 'sales', getData: () => data } : null,
      getSeries: () => [{ id: 'sales', getData: () => data }],
      getComponent: () => ({
        coordinateSystem: {
          getRect: () => ({ x: 20, y: 8, width: 120, height: 80 }),
        },
      }),
    }),
    getZr: () => ({
      painter: {
        getRenderedCanvas: () => ({ getContext: () => canvasContext }),
      },
    }),
  };
}

const outdir = await mkdtemp(join(tmpdir(), 'bi-chart-measurement-'));
try {
  const outfile = join(outdir, 'chartRenderedMeasurement.mjs');
  await build({
    entryPoints: ['apps/shared/chartRenderedMeasurement.ts'],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });
  const measurement = await import(pathToFileURL(outfile).href);

  const sampledCanvasContext = {
    measureText: (text) => ({ width: String(text).length * 7 }),
    getImageData: (x, y) => ({
      data: new Uint8ClampedArray([
        Math.round(x), Math.round(y), 30, 255,
      ]),
    }),
  };
  const measured = measurement.collectChartRenderedMeasurement({
    chart: chartStub({ canvasContext: sampledCanvasContext }),
    generation: 'g-tail',
    labelRequests: [
      { seriesId: 'sales', renderIndex: 0, text: '尾窗值', fontSize: 12, fontFamily: 'SimSun', value: -42 },
      { seriesId: 'sales', renderIndex: 1, text: '隐藏值', fontSize: 12, fontFamily: 'SimSun' },
    ],
  });

  assert.equal(measured.generation, 'g-tail');
  assert.deepEqual(measured.plotRect, { x: 20, y: 8, width: 120, height: 80 });
  assert.deepEqual(measured.visibleWindow, { startRawIndex: 150, endRawIndex: 151 });
  assert.equal(measured.marks.length, 1, 'hidden marks must not get invented rectangles');
  assert.equal(measured.marks[0].seriesId, 'sales');
  assert.equal(measured.marks[0].rawIndex, 150);
  assert.equal(measured.marks[0].categoryIndex, 150);
  assert.deepEqual(measured.marks[0].barRect, { x: 24, y: 18, width: 96, height: 12 });
  assert.equal(measured.marks[0].barHostSamples.length > 0, true);
  assert.deepEqual(measured.marks[0].barHostSamples[0], { status: 'sampled', r: 72, g: 24, b: 30, a: 1 });
  assert.equal(measured.labels[0].rawIndex, 150);
  assert.equal(measured.labels[0].measuredWidth, 21);
  assert.equal(measured.labels[0].measuredHeight, 12);
  assert.equal(measured.marks[0].value, -42, 'measurement must preserve signed values for rendered label geometry');
  assert.equal(measured.labels[0].value, -42, 'labels must preserve signed values for end-point decisions');

  const unknown = measurement.collectChartRenderedMeasurement({
    chart: chartStub({
      canvasContext: {
        measureText: () => ({ width: 30 }),
        getImageData: () => {
          throw new Error('tainted canvas');
        },
      },
    }),
    generation: 'g-unknown',
    labelRequests: [{ seriesId: 'sales', renderIndex: 0, text: '安全降级', fontSize: 12, fontFamily: 'SimSun' }],
  });
  assert.equal(unknown.marks[0].barHostSamples[0].status, 'unknown');
  assert.equal(unknown.surfaceHostSamples[0].status, 'unknown');

  const missing = measurement.collectChartRenderedMeasurement({
    chart: chartStub({ canvasContext: sampledCanvasContext }),
    generation: 'g-missing',
    labelRequests: [{ seriesId: 'missing', renderIndex: 0, text: '缺失', fontSize: 12, fontFamily: 'SimSun' }],
  });
  assert.deepEqual(missing.marks, []);
  assert.deepEqual(missing.labels, []);
} finally {
  await rm(outdir, { recursive: true, force: true });
}

console.log('chart rendered measurement tests passed');
