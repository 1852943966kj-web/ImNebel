import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const adminBase = process.env.ADMIN_BASE || 'http://127.0.0.1:5191';
const artifactDir = resolve('artifacts/ai-html-sandbox');
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);
const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));

mkdirSync(artifactDir, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
});
const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
const page = await context.newPage();
const unexpectedErrors = [];

page.on('pageerror', (error) => unexpectedErrors.push(`pageerror: ${error.message}`));
page.on('console', (message) => {
  if (message.type() !== 'error') return;
  if (/Content Security Policy|Fetch API cannot load|Failed to load resource: the server responded with a status of 404/i.test(message.text())) return;
  unexpectedErrors.push(`console: ${message.text()}`);
});

await page.route('**/api/common/auth/me', (route) =>
  route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      code: 0,
      message: 'success',
      data: {
        userId: '1',
        userCode: 'm0_browser_gate',
        username: 'M0 浏览器门禁',
        deptId: null,
        deptName: null,
        adminLevel: 'system',
        roles: [],
      },
      requestId: 'm0-browser-gate',
    }),
  }),
);

async function currentSandboxFrame() {
  const iframeElement = await page.locator('[data-testid="ai-html-sandbox-frame"]').elementHandle();
  assert.ok(iframeElement, 'sandbox iframe 未渲染');
  const frame = await iframeElement.contentFrame();
  assert.ok(frame, 'sandbox iframe 上下文不可用');
  return frame;
}

async function waitForRuntimeReady(frame) {
  await frame.waitForFunction(() => document.querySelector('.executive-dashboard')?.dataset.queryState === 'ready');
}

async function blockSnapshots(frame) {
  return frame.evaluate(() => Object.fromEntries(
    ['heading', 'metrics', 'trend', 'ranking'].map((blockId) => [
      blockId,
      document.querySelector(`[data-ai-block-id="${blockId}"]`)?.outerHTML,
    ]),
  ));
}

try {
  await page.goto(`${adminBase}/login`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.evaluate(() => localStorage.setItem('accessToken', 'block-patch-poc-token'));
  await page.goto(`${adminBase}/ai-html/sandbox-poc`, { waitUntil: 'domcontentloaded', timeout: 30_000 });

  let frame = await currentSandboxFrame();
  await waitForRuntimeReady(frame);

  await frame.click('[data-ai-block-id="ranking"] .panel-heading');
  await page.locator('[data-block-id="ranking"].active').waitFor();
  assert.equal(
    await frame.locator('[data-ai-block-id="ranking"]').evaluate((element) => element.classList.contains('sanqingqi-ai-block-selected')),
    true,
  );

  await page.locator('[data-block-id="heading"]').click();
  await frame.waitForFunction(() => document.querySelector('[data-ai-block-id="heading"]')?.classList.contains('sanqingqi-ai-block-selected'));
  assert.equal(
    await frame.locator('[data-ai-block-id="ranking"]').evaluate((element) => element.classList.contains('sanqingqi-ai-block-selected')),
    false,
  );

  const beforeBlocks = await blockSnapshots(frame);
  const beforeRuntimeInstance = await frame.evaluate(() => window.__queryBridgePoc.runtimeInstanceId);
  await page.locator('[data-testid="block-patch-text"]').fill('区域增长与风险驾驶舱');
  await page.locator('[data-testid="apply-block-patch"]').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="patch-result"]')?.textContent?.includes('html / styles / script'));

  frame = await currentSandboxFrame();
  await waitForRuntimeReady(frame);
  await frame.waitForFunction(() => document.querySelector('[data-ai-block-id="heading"]')?.getAttribute('data-ai-patch-state') === 'applied');
  const patchedBlocks = await blockSnapshots(frame);
  const patchedState = await frame.evaluate(() => {
    const heading = document.querySelector('[data-ai-block-id="heading"]');
    const style = getComputedStyle(heading);
    return {
      title: heading.querySelector('[data-ai-edit-key="title"]')?.textContent,
      patchState: heading.getAttribute('data-ai-patch-state'),
      patchBlock: heading.getAttribute('data-ai-patch-block'),
      color: style.color,
      backgroundColor: style.backgroundColor,
      revenue: document.querySelector('#metric-revenue')?.textContent,
      queryState: document.querySelector('.executive-dashboard')?.dataset.queryState,
      runtimeInstanceId: window.__queryBridgePoc.runtimeInstanceId,
    };
  });
  assert.equal(patchedState.title, '区域增长与风险驾驶舱');
  assert.equal(patchedState.patchState, 'applied');
  assert.equal(patchedState.patchBlock, 'heading');
  assert.equal(patchedState.color, 'rgb(24, 79, 67)');
  assert.equal(patchedState.backgroundColor, 'rgb(238, 247, 243)');
  assert.match(patchedState.revenue, /8,426,190/);
  assert.equal(patchedState.queryState, 'ready');
  assert.notEqual(patchedState.runtimeInstanceId, beforeRuntimeInstance, '资产补丁应创建新的 sandbox runtime 实例');
  assert.notEqual(patchedBlocks.heading, beforeBlocks.heading, '选中区块应发生变化');
  ['metrics', 'trend', 'ranking'].forEach((blockId) => {
    assert.equal(patchedBlocks[blockId], beforeBlocks[blockId], `未选中区块 ${blockId} 不应变化`);
  });

  const postPatchQuery = await frame.evaluate(async () => {
    const result = await window.SanqingqiBI.query('weekly_revenue', { range: 'year' });
    try {
      await window.SanqingqiBI.query('private_query', {});
      return { range: result.range, privateCode: 'NOT_REJECTED' };
    } catch (error) {
      return { range: result.range, privateCode: error.code };
    }
  });
  assert.deepEqual(postPatchQuery, { range: 'year', privateCode: 'QUERY_NOT_BOUND' });
  await page.screenshot({ path: resolve(artifactDir, 'sandbox-block-patch-applied.png'), fullPage: true });

  await page.locator('[data-testid="undo-block-patch"]').click();
  frame = await currentSandboxFrame();
  await waitForRuntimeReady(frame);
  const undoneState = await frame.evaluate(() => {
    const heading = document.querySelector('[data-ai-block-id="heading"]');
    return {
      title: heading.querySelector('[data-ai-edit-key="title"]')?.textContent,
      patchState: heading.getAttribute('data-ai-patch-state'),
      revenue: document.querySelector('#metric-revenue')?.textContent,
      queryState: document.querySelector('.executive-dashboard')?.dataset.queryState,
      firstBarValue: document.querySelector('.ranking-list i')?.style.getPropertyValue('--value'),
    };
  });
  assert.equal(undoneState.title, '区域经营脉搏');
  assert.equal(undoneState.patchState, null);
  assert.match(undoneState.revenue, /8,426,190/);
  assert.equal(undoneState.queryState, 'ready');
  assert.equal(undoneState.firstBarValue, '100%');
  assert.equal(await page.locator('[data-testid="undo-block-patch"]').isDisabled(), true);
  assert.equal(unexpectedErrors.length, 0, unexpectedErrors.join('\n'));

  await page.waitForTimeout(350);
  await page.screenshot({ path: resolve(artifactDir, 'sandbox-block-patch-undone.png'), fullPage: true });
  console.log(JSON.stringify({
    ok: true,
    selectedBlock: 'heading',
    changedFiles: ['html', 'styles', 'script'],
    otherBlocksUnchanged: ['metrics', 'trend', 'ranking'],
    queryBridgeAfterPatch: postPatchQuery,
    undoRestoredTitle: undoneState.title,
    screenshots: [
      'artifacts/ai-html-sandbox/sandbox-block-patch-applied.png',
      'artifacts/ai-html-sandbox/sandbox-block-patch-undone.png',
    ],
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
