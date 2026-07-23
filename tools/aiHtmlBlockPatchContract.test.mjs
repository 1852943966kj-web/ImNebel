import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-ai-html-block-patch-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('block-patch.js', outdir);

await build({
  entryPoints: ['apps/shared/aiHtmlBlockPatch.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'browser',
  format: 'iife',
  globalName: 'AiHtmlBlockPatchModule',
  target: 'chrome120',
});
const browserBundle = await readFile(outfile, 'utf8');
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);
const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
const page = await browser.newPage();

try {
  await page.goto('about:blank');
  await page.addScriptTag({ content: browserBundle });
  const result = await page.evaluate(() => {
    const blocks = [
      {
        blockId: 'alpha',
        label: 'Alpha',
        kind: 'section',
        selector: '[data-ai-block-id="alpha"]',
        queryIds: ['query_alpha'],
      },
      {
        blockId: 'beta',
        label: 'Beta',
        kind: 'metric',
        selector: '[data-ai-block-id="beta"]',
        queryIds: ['query_beta'],
      },
    ];
    const asset = {
      html: '<section data-ai-block-id="alpha"><h2 data-ai-edit-key="title">Alpha title</h2></section><section data-ai-block-id="beta"><h2 data-ai-edit-key="title">Beta title</h2></section>',
      styles: '.base { color: #111; }',
      script: 'window.bridgeMarker = "query_alpha,query_beta";',
    };
    const before = AiHtmlBlockPatchModule.captureAiHtmlBlockSnapshots(asset.html, blocks);
    const patched = AiHtmlBlockPatchModule.applyAiHtmlScopedBlockPatch(asset, blocks, {
      blockId: 'alpha',
      textChanges: [{ editKey: 'title', text: 'Alpha changed' }],
      styleDeclarations: { color: '#184f43', 'background-color': '#eef7f3' },
      runtimeAttributes: { 'data-ai-patch-state': 'applied' },
    });
    const after = AiHtmlBlockPatchModule.captureAiHtmlBlockSnapshots(patched.asset.html, blocks);

    document.body.innerHTML = patched.asset.html;
    const runtimeScript = document.createElement('script');
    runtimeScript.textContent = patched.asset.script;
    document.body.append(runtimeScript);

    const patchedAgain = AiHtmlBlockPatchModule.applyAiHtmlScopedBlockPatch(patched.asset, blocks, {
      blockId: 'alpha',
      styleDeclarations: { color: '#245b8f' },
      runtimeAttributes: { 'data-ai-patch-state': 'updated' },
    });

    const rejectionMessages = [];
    const invalidPatches = [
      { blockId: 'missing', textChanges: [{ editKey: 'title', text: 'x' }] },
      { blockId: 'alpha', textChanges: [{ editKey: 'missing_key', text: 'x' }] },
      { blockId: 'alpha', styleDeclarations: { color: 'url(https://evil.invalid)' } },
      { blockId: 'alpha', runtimeAttributes: { 'data-ai-block-id': 'beta' } },
    ];
    invalidPatches.forEach((patch) => {
      try {
        AiHtmlBlockPatchModule.applyAiHtmlScopedBlockPatch(asset, blocks, patch);
        rejectionMessages.push('NOT_REJECTED');
      } catch (error) {
        rejectionMessages.push(error.message);
      }
    });

    return {
      changedFiles: patched.changedFiles,
      alphaBefore: before.alpha,
      alphaAfter: after.alpha,
      betaBefore: before.beta,
      betaAfter: after.beta,
      styles: patched.asset.styles,
      script: patched.asset.script,
      runtimeAttribute: document.querySelector('[data-ai-block-id="alpha"]')?.getAttribute('data-ai-patch-state'),
      bridgeMarker: window.bridgeMarker,
      styleMarkerCount: (patchedAgain.asset.styles.match(/sanqingqi-ai-block-style:alpha:start/g) || []).length,
      scriptMarkerCount: (patchedAgain.asset.script.match(/sanqingqi-ai-block-script:alpha:start/g) || []).length,
      rejectionMessages,
    };
  });

  assert.deepEqual(result.changedFiles, ['html', 'styles', 'script']);
  assert.match(result.alphaBefore, /Alpha title/);
  assert.match(result.alphaAfter, /Alpha changed/);
  assert.equal(result.betaAfter, result.betaBefore, '未选中区块必须保持字节等价的 outerHTML');
  assert.match(result.styles, /\[data-ai-block-id="alpha"\]/);
  assert.doesNotMatch(result.styles, /sanqingqi-ai-block-style:beta/);
  assert.match(result.script, /window\.bridgeMarker/);
  assert.equal(result.runtimeAttribute, 'applied');
  assert.equal(result.bridgeMarker, 'query_alpha,query_beta');
  assert.equal(result.styleMarkerCount, 1, '重复补丁应更新受管 CSS 片段而非累加');
  assert.equal(result.scriptMarkerCount, 1, '重复补丁应更新受管 JS 片段而非累加');
  assert.ok(result.rejectionMessages.every((message) => message !== 'NOT_REJECTED'));
} finally {
  await page.close();
  await browser.close();
  await rm(outdir, { recursive: true, force: true });
}

console.log('ai html block patch contract tests passed');
