import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import {
  projectCartesianLabelLayoutEvidence,
} from './chartGeometryLabelEvidence.mjs';

const outdir = resolve('.tmp-chart-geometry-label-evidence-test');
const runtimeOutfile = resolve(outdir, 'chartRuntime.mjs');
const optionOutfile = resolve(outdir, 'chartRuntimeOption.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

try {
  await Promise.all([
    build({
      entryPoints: [resolve('packages/schemas/src/chart-runtime.ts')],
      outfile: runtimeOutfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
    }),
    build({
      entryPoints: [resolve('apps/shared/chartRuntimeOption.ts')],
      outfile: optionOutfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
    }),
  ]);
  const runtime = await import(`${pathToFileURL(runtimeOutfile).href}?v=${Date.now()}`);
  const { buildRuntimeChartOption } = await import(`${pathToFileURL(optionOutfile).href}?v=${Date.now()}`);
  const spec = runtime.migrateLegacyChartConfigToSpec({
    chartId: 'real-option-label-evidence',
    viewConfig: {
      chartType: 'bar',
      xField: ['类目'],
      yFields: [
        { field: '收入', aggregation: 'SUM' },
        { field: '成本', aggregation: 'SUM' },
      ],
    },
    dataSource: { kind: 'analysis', analysisTableId: 'qa' },
  });
  const renderTokens = {
    text: { primary: '#1f2329', secondary: '#4e5969', muted: '#86909c' },
    border: { subtle: '#e5e6eb' },
    surface: { component: 'transparent', plot: 'transparent' },
    chart: {
      axis: '#4e5969',
      grid: '#e5e6eb',
      palette: ['#1677ff', '#14c9c9'],
      barRadius: 2,
      bar: { radius: 2, fillMode: 'solid', gradientStops: [], glow: 'transparent' },
      line: { width: 2, glow: 'transparent', areaOpacity: 0.12, symbolSize: 6 },
      label: { color: '#1f2329', fontSize: 12, density: 'auto' },
      legend: { color: '#4e5969', inactiveColor: '#c9cdd4', itemWidth: 12, itemHeight: 8 },
    },
    gauge: { track: '#e5e6eb', progress: ['#1677ff'], pointer: '#1f2329' },
    tooltip: { background: '#ffffff', text: '#1f2329', border: '#e5e6eb' },
  };
  const categoryCount = 84;
  const rows = Array.from({ length: categoryCount }, (_unused, index) => ({
    类目: `类目${index + 1}`,
    收入: 100 + (index % 7) * 9,
    成本: 60 + (index % 5) * 7,
  }));
  const result = runtime.buildChartDataResult(spec, rows);
  const option = buildRuntimeChartOption({
    spec,
    result,
    renderTokens,
    container: { width: 720, height: 360, role: 'panel', density: 'normal' },
  });
  const serializedSurfaceOption = JSON.parse(JSON.stringify(option));
  const records = ['dashboard-editor', 'analysis-editor', 'portal-dashboard'].map((surfaceRole) => ({
      surfaceRole,
      evidence: projectCartesianLabelLayoutEvidence(structuredClone(serializedSurfaceOption)),
      seriesLengths: serializedSurfaceOption.series.map((item) => item.data.length),
    }));
  for (const record of records) {
    assert.equal(record.evidence.labelLayoutComplete, true);
    assert.equal(record.evidence.labelLayoutApplicable, true);
    assert.equal(record.evidence.overlapCount, 0);
    assert.equal(record.evidence.windowMaximal, true);
    assert.equal(Number(record.evidence.geometryMaximumVisibleCount) >= Number(record.evidence.maximumVisibleCount), true);
    assert.equal(['all-data', 'viewport', 'collision'].includes(record.evidence.capacityLimitReason), true);
    assert.equal(typeof record.evidence.capacityLimitSource, 'string');
    assert.equal(record.evidence.logicalWidth, 720);
    assert.equal(record.evidence.logicalHeight, 360);
    assert.equal(Array.isArray(record.evidence.displacedLabelIds), true);
    assert.equal(Array.isArray(record.evidence.guidedLabelIds), true);
    assert.equal(Array.isArray(record.evidence.placements), true);
    assert.equal(record.evidence.placements.length, record.evidence.labelCount);
    assert.equal(record.seriesLengths.every((length) => length === categoryCount), true);
  }
  assert.deepEqual(records[0].evidence, records[1].evidence);
  assert.deepEqual(records[1].evidence, records[2].evidence);
} finally {
  await rm(outdir, { recursive: true, force: true });
}

console.log('chartGeometryLabelEvidence tests passed');
