import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const adminBase = process.env.ADMIN_BASE || 'http://127.0.0.1:5192';
const sampleCount = Math.max(10, Number(process.env.SAMPLES || 25));
const firstComponentThresholdMs = 1_500;
const outputPath = resolve('artifacts/ai-html-sandbox/performance-baseline.json');
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);
const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));

mkdirSync(resolve('artifacts/ai-html-sandbox'), { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
});
const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
const samples = [];

function elapsedMs(startedAt) {
  return Number(process.hrtime.bigint() - startedAt) / 1_000_000;
}

function round(value) {
  return Math.round(value * 10) / 10;
}

function percentile(values, percentileValue) {
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.max(0, Math.ceil(percentileValue * sorted.length) - 1);
  return round(sorted[index]);
}

function summarize(key) {
  const values = samples.map((sample) => sample[key]);
  return {
    minMs: round(Math.min(...values)),
    p50Ms: percentile(values, 0.5),
    p95Ms: percentile(values, 0.95),
    maxMs: round(Math.max(...values)),
  };
}

try {
  for (let index = 0; index < sampleCount; index += 1) {
    const page = await context.newPage();
    const unexpectedErrors = [];
    page.on('pageerror', (error) => unexpectedErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      if (/Content Security Policy|Fetch API cannot load|Failed to load resource: the server responded with a status of 404/i.test(message.text())) return;
      unexpectedErrors.push(message.text());
    });

    await page.goto(`${adminBase}/login`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.evaluate(() => localStorage.setItem('accessToken', 'performance-poc-token'));
    const startedAt = process.hrtime.bigint();
    await page.goto(`${adminBase}/ai-html/sandbox-poc`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const iframeElement = await page.locator('[data-testid="ai-html-sandbox-frame"]').elementHandle();
    assert.ok(iframeElement, `sample ${index + 1}: sandbox iframe 未渲染`);
    const frame = await iframeElement.contentFrame();
    assert.ok(frame, `sample ${index + 1}: sandbox iframe 上下文不可用`);
    await frame.locator('.executive-dashboard').waitFor({ timeout: 10_000 });
    const shellMs = elapsedMs(startedAt);
    await frame.waitForFunction(() => {
      const text = document.querySelector('#metric-revenue')?.textContent || '';
      return text !== '--' && /\d/.test(text);
    });
    const firstComponentMs = elapsedMs(startedAt);
    await frame.waitForFunction(() => document.querySelector('.executive-dashboard')?.dataset.queryState === 'ready');
    const fullMockDataMs = elapsedMs(startedAt);
    const srcdocBytes = Buffer.byteLength(await page.locator('[data-testid="ai-html-sandbox-frame"]').getAttribute('srcdoc') || '', 'utf8');
    assert.equal(unexpectedErrors.length, 0, `sample ${index + 1}: ${unexpectedErrors.join(' | ')}`);

    samples.push({
      sample: index + 1,
      shellMs: round(shellMs),
      firstComponentMs: round(firstComponentMs),
      fullMockDataMs: round(fullMockDataMs),
      srcdocBytes,
    });
    await page.close();
  }

  const report = {
    generatedAt: new Date().toISOString(),
    targetUrl: `${adminBase}/ai-html/sandbox-poc`,
    buildMode: 'vite-preview-production-build',
    sampleCount,
    environment: {
      node: process.version,
      browser: await browser.version(),
      viewport: { width: 1440, height: 920 },
      executablePath: executablePath || 'playwright-managed chromium',
    },
    thresholds: {
      firstMockComponentP95Ms: firstComponentThresholdMs,
    },
    coldSample: samples[0],
    summary: {
      shell: summarize('shellMs'),
      firstComponent: summarize('firstComponentMs'),
      fullMockData: summarize('fullMockDataMs'),
      srcdocBytes: {
        min: Math.min(...samples.map((sample) => sample.srcdocBytes)),
        max: Math.max(...samples.map((sample) => sample.srcdocBytes)),
      },
    },
    pass: {
      firstMockComponentP95: summarize('firstComponentMs').p95Ms < firstComponentThresholdMs,
    },
    samples,
  };
  writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  assert.equal(
    report.pass.firstMockComponentP95,
    true,
    `首个模拟组件 P95 ${report.summary.firstComponent.p95Ms}ms 未达到 ${firstComponentThresholdMs}ms`,
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await context.close();
  await browser.close();
}
