import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-render-metrics-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('renderMetrics.mjs', outdir);
await build({ entryPoints: ['apps/shared/renderMetrics.ts'], outfile: fileURLToPath(outfile), bundle: true, platform: 'node', format: 'esm' });
const { createRenderMetrics, visualPxToLogicalCssPx } = await import(pathToFileURL(fileURLToPath(outfile)).href);
const metricOutfile = new URL('metricCard.mjs', outdir);
await build({ entryPoints: ['apps/shared/metricCard.ts'], outfile: fileURLToPath(metricOutfile), bundle: true, platform: 'node', format: 'esm' });
const { solveMetricCardLayout } = await import(pathToFileURL(fileURLToPath(metricOutfile)).href);

const quarter = createRenderMetrics({ width: 960, height: 400 }, 0.25, 2);
assert.deepEqual(quarter.visualSize, { width: 240, height: 100 });
assert.equal(visualPxToLogicalCssPx(20, quarter), 80);
assert.equal(createRenderMetrics({ width: 480, height: 200 }, 0.5, 1).visualSize.width, 240);
assert.equal(quarter.dpr, 2);

const metricLogical = createRenderMetrics({ width: 340, height: 320 }, 1, 1);
const metricProjected = createRenderMetrics({ width: 340, height: 320 }, 0.7, 1);
const logicalLayout = solveMetricCardLayout({ layout: 'hero-support-2', itemCount: 3, metrics: metricLogical, spacing: 12 });
const doubleScaledLayout = solveMetricCardLayout({ layout: 'hero-support-2', itemCount: 3, metrics: metricProjected, spacing: 12 });
assert.equal(logicalLayout.resolvedMode, 'hero-2');
assert.equal(doubleScaledLayout.resolvedMode, 'stacked-fit');
assert.equal(doubleScaledLayout.overflow, 'none');
assert.equal(visualPxToLogicalCssPx(14, metricProjected), 20);
console.log('render metrics tests passed');
