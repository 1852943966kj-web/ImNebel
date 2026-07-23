import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const outputDir = resolve('.tmp/chart-viewport-qa');
const bundlePath = resolve(outputDir, 'chart-viewport-qa.js');
await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });

await build({
  stdin: {
    resolveDir: resolve('.'),
    sourcefile: 'chart-viewport-qa-entry.ts',
    contents: `
      import * as echarts from 'echarts';
      import { buildAxisChartOption, normalizeChartViewConfig } from './apps/shared/chartConfig.ts';

      const tokens = {
        text: { primary: '#EAF8FF', secondary: '#B9D8E8', muted: '#7696A8' },
        border: { subtle: 'rgba(125, 237, 247, 0.40)' },
        surface: { plot: 'transparent' },
        chart: {
          axis: 'rgba(125, 216, 239, 0.64)',
          grid: 'rgba(117, 201, 226, 0.16)',
          palette: ['#4DB5FF', '#32E0C4', '#FFD075'],
          barRadius: 5,
          bar: { radius: 5, maxWidth: 42, fillMode: 'gradient', gradientStops: ['#7CF4FF', '#1687DE'], glow: 'rgba(124, 244, 255, 0.26)' },
          line: { width: 3, glow: 'rgba(50, 224, 196, 0.28)', areaOpacity: 0.08, symbolSize: 6 },
          label: { color: '#D4F3FF', fontSize: 11, density: 'all' },
          legend: { color: '#B9D8E8', inactiveColor: '#557485', itemWidth: 12, itemHeight: 8 },
        },
        tooltip: { background: '#04233B', text: '#F2FBFF', border: 'rgba(125, 237, 247, 0.40)' },
      };

      function canvasEvidence(chart, option) {
        const canvas = chart.getDom().querySelector('canvas');
        const context = canvas?.getContext('2d');
        const pixels = context?.getImageData(0, 0, canvas.width, canvas.height).data || [];
        let nonTransparent = 0;
        for (let index = 3; index < pixels.length; index += 4) {
          if (pixels[index] > 0) nonTransparent += 1;
        }
        const texts = chart.getZr().storage.getDisplayList()
          .map((item) => String(item?.style?.text || ''))
          .filter(Boolean);
        return { option, texts, nonTransparent, width: canvas?.width || 0, height: canvas?.height || 0 };
      }

      window.renderChartViewportQa = async () => {
        const horizontalRows = Array.from({ length: 12 }, (_, index) => ({
          product: '主产品-' + (index + 1) + '-水性环保系列',
          sales: 7060000 - index * 320000,
        }));
        const horizontalOption = buildAxisChartOption({
          config: normalizeChartViewConfig({
            chartType: 'horizontalBar',
            xField: ['product'],
            yFields: [{ field: 'sales', displayName: '实际销售额', aggregation: 'SUM', unit: 'wan', unitSuffix: '万' }],
            showLabel: true,
          }),
          rows: horizontalRows,
          size: { width: 560, height: 720 },
          renderScale: 1,
          renderTokens: tokens,
        });
        const comboRows = Array.from({ length: 6 }, (_, index) => ({
          owner: '负责人' + (index + 1),
          target: 800000 + index * 100000,
          rate: 70 + index * 4,
        }));
        const comboOption = buildAxisChartOption({
          config: normalizeChartViewConfig({
            chartType: 'combo',
            xField: ['owner'],
            barMeasures: [{ field: 'target', displayName: '目标', aggregation: 'SUM', unit: 'wan', unitSuffix: '万' }],
            lineMeasures: [{ field: 'rate', displayName: '完成率', aggregation: 'AVG', unitSuffix: '%' }],
            showLabel: true,
          }),
          rows: comboRows,
          size: { width: 500, height: 350 },
          renderScale: 1,
          renderTokens: tokens,
        });
        horizontalOption.animation = false;
        comboOption.animation = false;
        const horizontal = echarts.init(document.getElementById('horizontal'));
        const combo = echarts.init(document.getElementById('combo'));
        horizontal.setOption(horizontalOption, true);
        combo.setOption(comboOption, true);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return {
          horizontal: canvasEvidence(horizontal, horizontalOption),
          combo: canvasEvidence(combo, comboOption),
        };
      };
    `,
  },
  outfile: bundlePath,
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'chrome120',
});

const chromePath = process.env.PLAYWRIGHT_CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await chromium.launch(
  existsSync(chromePath)
    ? { headless: true, executablePath: chromePath }
    : { headless: true },
);

try {
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><head><style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 22px; background: #031b31; color: #eaf8ff; font-family: system-ui, sans-serif; }
    main { display: grid; grid-template-columns: 560px 500px; gap: 28px; align-items: start; }
    section { border: 1px solid rgba(125,237,247,.4); background: rgba(3,70,103,.68); }
    h2 { height: 36px; margin: 0; padding: 9px 12px 5px; font-size: 16px; line-height: 22px; }
    #horizontal { width: 560px; height: 720px; }
    #combo { width: 500px; height: 350px; }
  </style></head><body><main>
    <section><h2>主产品销售额</h2><div id="horizontal"></div></section>
    <section><h2>销售目标完成情况</h2><div id="combo"></div></section>
  </main></body></html>`);
  await page.addScriptTag({ path: bundlePath });
  const evidence = await page.evaluate(() => window.renderChartViewportQa());

  assert.equal(evidence.horizontal.option.title.show, false);
  assert.equal(evidence.horizontal.option.grid.containLabel, false);
  assert.ok(evidence.horizontal.option.grid.left < 250);
  assert.ok(evidence.horizontal.texts.some((text) => text.startsWith('主产品-')),
    `横向排行必须实际绘制纵轴类目标签: ${JSON.stringify(evidence.horizontal.texts)}`);
  assert.ok(evidence.horizontal.texts.some((text) => text === '0' || text.includes('万')),
    `横向排行必须实际绘制横轴刻度或数据标签: ${JSON.stringify(evidence.horizontal.texts)}`);
  assert.ok(evidence.horizontal.nonTransparent > 10_000, '横向排行画布不得为空');

  assert.equal(evidence.combo.option.title.show, false);
  assert.equal(evidence.combo.option.grid.containLabel, false);
  assert.ok(evidence.combo.option.grid.bottom < 92);
  assert.ok(evidence.combo.texts.some((text) => text.startsWith('负责人')),
    `组合图必须实际绘制横轴类目标签: ${JSON.stringify(evidence.combo.texts)}`);
  assert.ok(evidence.combo.texts.includes('目标') && evidence.combo.texts.includes('完成率'),
    `组合图必须实际绘制图例: ${JSON.stringify(evidence.combo.texts)}`);
  assert.ok(evidence.combo.texts.some((text) => text === '0' || text.includes('%') || text.includes('万')),
    `组合图必须实际绘制纵轴刻度或数据标签: ${JSON.stringify(evidence.combo.texts)}`);
  assert.ok(evidence.combo.nonTransparent > 5_000, '组合图画布不得为空');

  await page.screenshot({ path: resolve(outputDir, 'chart-viewport.png'), fullPage: true });
  console.log(JSON.stringify({
    screenshot: resolve(outputDir, 'chart-viewport.png'),
    horizontal: {
      grid: evidence.horizontal.option.grid,
      renderedTextCount: evidence.horizontal.texts.length,
      nonTransparent: evidence.horizontal.nonTransparent,
    },
    combo: {
      grid: evidence.combo.option.grid,
      renderedTextCount: evidence.combo.texts.length,
      nonTransparent: evidence.combo.nonTransparent,
    },
  }, null, 2));
} finally {
  await browser.close();
}
