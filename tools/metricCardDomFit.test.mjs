import assert from 'node:assert/strict';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import vue from '@vitejs/plugin-vue';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const outdir = resolve('.tmp-metric-card-dom-fit-test');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

await writeFile(resolve(outdir, 'index.html'), `
  <!doctype html>
  <html>
    <body>
      <div id="app"></div>
      <script type="module" src="./main.ts"></script>
    </body>
  </html>
`, 'utf8');

await writeFile(resolve(outdir, 'main.ts'), `
  import { createApp, h } from 'vue';
  import MetricCardRenderer from '../apps/shared/components/MetricCardRenderer.vue';
  import { resolveDashboardRenderTokens } from '../apps/shared/dashboardThemes';
  import { solveMetricCardLayout, solveMetricTypography } from '../apps/shared/metricCard';

  const items = [
    { id: 'actual-sales', label: '实际销售额', displayParts: { prefix: '￥', numeric: '17,226.36', unit: '万', suffix: '', fullText: '￥17,226.36万' }, statusText: '↑' },
    { id: 'expense-ratio-with-video', label: '人员费比_含短视频', displayParts: { prefix: '', numeric: '26.69', unit: '%', suffix: '达标', fullText: '26.69%达标' }, statusText: '↓' },
    { id: 'expense-ratio-without-video', label: '人员费比_不含短视频', displayParts: { prefix: '', numeric: '24.94', unit: '%', suffix: '', fullText: '24.94%' }, statusText: '—' },
  ];
  const measureText = ({ text, family = 'SimSun, 宋体, serif', weight = 400, size }) => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return String(text || '').length * size * 0.55;
    context.font = weight + ' ' + size + 'px ' + family;
    return context.measureText(String(text || '')).width;
  };
  const fixtures = [
    { id: 'tiny', width: 100, height: 30 },
    { id: 'small', width: 200, height: 150 },
  ].map((fixture) => {
    const metrics = {
      logicalSize: { width: fixture.width, height: fixture.height },
      visualSize: { width: fixture.width, height: fixture.height },
      renderScale: 1,
      dpr: 1,
    };
    const layout = solveMetricCardLayout({ layout: 'hero-support-1', itemCount: items.length, metrics, spacing: 12 });
    const typography = solveMetricTypography({
      metrics,
      layout,
      items: items.map((item) => ({ label: item.label, fullText: item.displayParts.fullText, unit: item.displayParts.unit })),
      unitRatio: 0.44,
      measureText,
    });
    return { ...fixture, metrics, layout, typography };
  });
  const tokens = resolveDashboardRenderTokens({ themeId: 'business-soft' });
  const renderState = { phase: 'ready', content: 'data', freshness: 'fresh' };

  createApp({
    render() {
      return h('div', fixtures.map((fixture) => h('div', {
        class: 'metric-card-host',
        'data-fixture-id': fixture.id,
        style: {
          width: fixture.width + 'px',
          height: fixture.height + 'px',
          fontFamily: 'SimSun, 宋体, serif',
        },
      }, [
        h(MetricCardRenderer, {
          items,
          metrics: fixture.metrics,
          layout: fixture.layout,
          typography: fixture.typography,
          tokens,
          renderState,
        }),
      ])));
    },
  }).mount('#app');

  window.__metricCardDomProbe = () => {
    return Array.from(document.querySelectorAll('.metric-card-host')).map((host) => {
      const fixture = fixtures.find((candidate) => candidate.id === host.dataset.fixtureId);
      const root = host.querySelector('.metric-card-renderer');
      const rootRect = root.getBoundingClientRect();
      const rows = Array.from(root.querySelectorAll('.metric-item')).map((row, index) => {
        const rowRect = row.getBoundingClientRect();
        const labelRect = row.querySelector('.metric-label').getBoundingClientRect();
        const valueRect = row.querySelector('.metric-value-line').getBoundingClientRect();
        const textElements = Array.from(row.querySelectorAll('.metric-label, .metric-value-prefix, .metric-value-text, .metric-value-unit, .metric-value-suffix, .metric-status'))
          .filter((element) => element.textContent.trim().length > 0);
        const textRects = textElements.map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            text: element.textContent.trim(),
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
            ownClipped: element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight,
            rowOverflow: rect.left < rowRect.left - 0.5
              || rect.right > rowRect.right + 0.5
              || rect.top < rowRect.top - 0.5
              || rect.bottom > rowRect.bottom + 0.5,
            rootOverflow: rect.left < rootRect.left - 0.5
              || rect.right > rootRect.right + 0.5
              || rect.top < rootRect.top - 0.5
              || rect.bottom > rootRect.bottom + 0.5,
          };
        });
        return {
          index,
          rowTop: rowRect.top - rootRect.top,
          rowBottom: rowRect.bottom - rootRect.top,
          clientHeight: row.clientHeight,
          scrollHeight: row.scrollHeight,
          clientWidth: row.clientWidth,
          scrollWidth: row.scrollWidth,
          verticalSeparation: valueRect.top >= labelRect.bottom - 0.5,
          textRects,
        };
      });
      return {
        id: fixture.id,
        rootClientHeight: root.clientHeight,
        rootScrollHeight: root.scrollHeight,
        rootClientWidth: root.clientWidth,
        rootScrollWidth: root.scrollWidth,
        layout: fixture.layout,
        typography: fixture.typography,
        rows,
      };
    });
  };
`, 'utf8');

async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    if (process.platform !== 'win32') throw error;
    return chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    });
  }
}

const vite = await createServer({
  root: resolve('.'),
  plugins: [vue()],
  logLevel: 'silent',
  server: { host: '127.0.0.1', port: 0 },
});

let browser;
try {
  await vite.listen();
  const address = vite.httpServer?.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 240, height: 160 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${port}/${outdir.split(/[\\\\/]/).pop()}/index.html`);
  await page.waitForFunction(() => typeof window.__metricCardDomProbe === 'function');
  await page.evaluate(() => new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
  const evidence = await page.evaluate(() => window.__metricCardDomProbe());

  for (const fixture of evidence) {
    assert.equal(fixture.layout.resolvedMode, 'stacked-fit');
    assert.equal(fixture.rootScrollHeight <= fixture.rootClientHeight, true, `${fixture.id} 根容器不得产生视觉裁切或隐藏溢出: ${JSON.stringify(fixture)}`);
    assert.equal(fixture.rootScrollWidth <= fixture.rootClientWidth, true, `${fixture.id} 根容器不得产生横向隐藏溢出: ${JSON.stringify(fixture)}`);
    for (const row of fixture.rows) {
      assert.equal(row.scrollHeight <= row.clientHeight, true, `${fixture.id} 第 ${row.index} 行不得产生纵向隐藏溢出: ${JSON.stringify(row)}`);
      assert.equal(row.scrollWidth <= row.clientWidth, true, `${fixture.id} 第 ${row.index} 行不得产生横向隐藏溢出: ${JSON.stringify(row)}`);
      for (const rect of row.textRects) {
        if (fixture.id === 'small') {
          assert.equal(rect.ownClipped, false, `${fixture.id} 第 ${row.index} 行文字 ${rect.text} 不得被自身盒裁切: ${JSON.stringify({ row, rect })}`);
        }
        assert.equal(rect.rowOverflow, false, `${fixture.id} 第 ${row.index} 行文字 ${rect.text} 必须完整落在所属行内: ${JSON.stringify({ row, rect })}`);
        assert.equal(rect.rootOverflow, false, `${fixture.id} 第 ${row.index} 行文字 ${rect.text} 必须完整落在指标卡根容器内: ${JSON.stringify({ row, rect })}`);
      }
      if (fixture.id === 'small') {
        assert.equal(fixture.typography[row.index]?.contentLayout, 'stacked', `small 第 ${row.index} 行必须由统一求解器选择上下分层: ${JSON.stringify(fixture.typography[row.index])}`);
        assert.equal(fixture.typography[row.index]?.unitFontSize >= 11, true, `small 第 ${row.index} 行单位字号不得低于共享说明文字层级: ${JSON.stringify(fixture.typography[row.index])}`);
        assert.equal(row.verticalSeparation, true, `small 第 ${row.index} 行标签和值不得重叠: ${JSON.stringify(row)}`);
      }
    }
  }
  console.log('metric card DOM fit tests passed');
} finally {
  await browser?.close();
  await vite.close();
}
