import assert from 'node:assert/strict';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import vue from '@vitejs/plugin-vue';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const outdir = resolve('.tmp-horizontal-bar-label-layer-test');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

await writeFile(resolve(outdir, 'index.html'), `
  <!doctype html><html><body><div id="app"></div><script type="module" src="./main.ts"></script></body></html>
`, 'utf8');
await writeFile(resolve(outdir, 'main.ts'), `
  import { createApp, h } from 'vue';
  import HorizontalBarLabelLayer from '../apps/shared/components/HorizontalBarLabelLayer.vue';

  const decision = {
    items: [{
      key: 'sales:150',
      seriesId: 'sales',
      rawIndex: 150,
      text: '123456789',
      placement: 'safe-rail',
      rect: { x: 99.2, y: 8, width: 40.8, height: 12 },
      color: '#1f2329',
      minimumContrast: 16,
    }],
    rail: {
      visible: true,
      rect: { x: 99.2, y: 8, width: 40.8, height: 40 },
      scrollX: true,
      scrollY: false,
      contentWidth: 66,
      contentHeight: 12,
      backgroundColor: '#ffffff',
    },
  };

  createApp({
    render() {
      return h('div', {
        id: 'host',
        style: {
          position: 'relative',
          width: '160px',
          height: '80px',
        },
      }, [h(HorizontalBarLabelLayer, { decision })]);
    },
  }).mount('#app');

  window.__labelLayerProbe = () => {
    const rail = document.querySelector('.horizontal-bar-label-layer__rail');
    const item = document.querySelector('[data-horizontal-bar-label]');
    const railRect = rail.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    const railStyle = getComputedStyle(rail);
    return {
      itemLeftInRail: itemRect.left - railRect.left,
      itemTopInRail: itemRect.top - railRect.top,
      itemRightInRail: itemRect.right - railRect.left,
      railClientWidth: rail.clientWidth,
      railScrollWidth: rail.scrollWidth,
      railBackgroundColor: railStyle.backgroundColor,
    };
  };
`, 'utf8');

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
  assert.equal(typeof address, 'object');
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 260, height: 160 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${address.port}/.tmp-horizontal-bar-label-layer-test/index.html`);
  await page.waitForSelector('[data-horizontal-bar-label]');
  const probe = await page.evaluate(() => window.__labelLayerProbe());
  assert.ok(Math.abs(probe.itemLeftInRail) <= 1, `safe rail label must render in rail-local x coordinates: ${JSON.stringify(probe)}`);
  assert.ok(Math.abs(probe.itemTopInRail) <= 1, `safe rail label must render in rail-local y coordinates: ${JSON.stringify(probe)}`);
  assert.equal(probe.railScrollWidth >= 66, true, `rail scroll width must preserve full label width: ${JSON.stringify(probe)}`);
  assert.notEqual(probe.railBackgroundColor, 'rgba(0, 0, 0, 0)', 'owned safe rail fallback background must be visible when supplied');
} finally {
  await browser?.close();
  await vite.close();
  await rm(outdir, { recursive: true, force: true });
}

console.log('horizontal bar label layer tests passed');
