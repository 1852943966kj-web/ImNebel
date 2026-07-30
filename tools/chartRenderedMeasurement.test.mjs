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

  const axisElements = [
    {
      type: 'text',
      style: { text: 'Long category label 01' },
      ignore: false,
      invisible: false,
      transform: [1, 0, 0, 1, 18, 90],
      getBoundingRect: () => rect(0, 0, 120, 12),
    },
    {
      type: 'text',
      style: { text: 'ignored' },
      ignore: true,
      invisible: false,
      getBoundingRect: () => rect(0, 0, 20, 12),
    },
  ];
  const axisModel = { componentIndex: 0 };
  const renderedAxisText = measurement.collectChartRenderedAxisTextBounds({
    getWidth: () => 200,
    getHeight: () => 100,
    getModel: () => ({
      findComponents: ({ mainType }) => mainType === 'xAxis' ? [axisModel] : [],
    }),
    getViewOfComponentModel: (model) => model === axisModel ? {
      group: { traverse: (visitor) => axisElements.forEach(visitor) },
    } : null,
  });
  assert.deepEqual(renderedAxisText.canvasRect, { x: 0, y: 0, width: 200, height: 100 });
  assert.deepEqual(renderedAxisText.items, [{
    axis: 'xAxis',
    axisIndex: 0,
    text: 'Long category label 01',
    rect: { x: 18, y: 90, width: 120, height: 12 },
  }]);

  assert.equal(
    typeof measurement.collectChartRenderedTextBounds,
    'function',
    '渲染测量必须覆盖系列标签、仪表盘文字和图例，不能只测坐标轴',
  );
  const seriesModel = { seriesIndex: 0 };
  const legendModel = { componentIndex: 0 };
  const clippedLegendText = [{
    type: 'text',
    style: { text: 'scroll-hidden-tail' },
    ignore: false,
    invisible: false,
    transform: [1, 0, 0, 1, 180, 82],
    __clipPaths: [{
      transform: [1, 0, 0, 1, 0, 0],
      getBoundingRect: () => rect(0, 0, 200, 100),
    }],
    getBoundingRect: () => rect(0, 0, 40, 12),
  }];
  const overlappingSeriesText = [
    {
      type: 'text',
      style: { text: '17,226.36万' },
      ignore: false,
      invisible: false,
      transform: [1, 0, 0, 1, 52, 64],
      getBoundingRect: () => rect(0, 0, 84, 22),
    },
    {
      type: 'text',
      style: { text: '17,226.36万' },
      ignore: false,
      invisible: false,
      transform: [1, 0, 0, 1, 88, 72],
      getBoundingRect: () => rect(0, 0, 74, 12),
    },
  ];
  const attachedSeriesLabel = {
    type: 'text',
    style: { text: '附着系列标签' },
    ignore: false,
    invisible: false,
    transform: [1, 0, 0, 1, 180, 82],
    __clipPaths: [{
      transform: [1, 0, 0, 1, 0, 0],
      getBoundingRect: () => rect(0, 0, 200, 100),
    }],
    getBoundingRect: () => rect(0, 0, 40, 12),
  };
  const attachedSeriesHosts = [
    {
      type: 'rect',
      ignore: false,
      invisible: false,
      getTextContent: () => attachedSeriesLabel,
    },
    {
      type: 'symbol',
      ignore: false,
      invisible: false,
      getTextContent: () => attachedSeriesLabel,
    },
  ];
  const renderedText = measurement.collectChartRenderedTextBounds({
    getWidth: () => 200,
    getHeight: () => 100,
    getModel: () => ({
      findComponents: ({ mainType }) => mainType === 'xAxis'
        ? [axisModel]
        : mainType === 'legend'
          ? [legendModel]
          : [],
      getSeries: () => [seriesModel],
    }),
    getViewOfComponentModel: (model) => model === axisModel
      ? { group: { traverse: (visitor) => axisElements.forEach(visitor) } }
      : model === legendModel
        ? { group: { traverse: (visitor) => clippedLegendText.forEach(visitor) } }
        : null,
    getViewOfSeriesModel: (model) => model === seriesModel ? {
      group: { traverse: (visitor) => [...overlappingSeriesText, ...attachedSeriesHosts].forEach(visitor) },
    } : null,
  });
  assert.equal(renderedText.items.length, 5);
  assert.equal(renderedText.items.filter((item) => item.role === 'series').length, 3);
  assert.deepEqual(
    renderedText.items.find((item) => item.text === '附着系列标签')?.rect,
    { x: 180, y: 82, width: 20, height: 12 },
    'series textContent attached to a ZRender graphic must use its own final transform and clip paths',
  );
  assert.equal(
    renderedText.items.filter((item) => item.text === '附着系列标签').length,
    1,
    'the same attached textContent must not be recorded twice when multiple hosts reference it',
  );
  assert.deepEqual(
    renderedText.items.find((item) => item.role === 'legend')?.rect,
    { x: 180, y: 82, width: 20, height: 12 },
    'scroll legend text must be measured after its ZRender clip paths are applied',
  );
  assert.deepEqual(renderedText.canvasRect, { x: 0, y: 0, width: 200, height: 100 });
} finally {
  await rm(outdir, { recursive: true, force: true });
}

console.log('chart rendered measurement tests passed');
