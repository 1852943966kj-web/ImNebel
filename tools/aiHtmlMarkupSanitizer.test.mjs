import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-ai-html-markup-sanitizer-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('sanitizer.js', outdir);

await build({
  entryPoints: ['apps/shared/aiHtmlSandbox.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'browser',
  format: 'iife',
  globalName: 'AiHtmlSandboxModule',
  target: 'chrome120',
});
const bundle = await readFile(outfile, 'utf8');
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
  await page.addScriptTag({ content: bundle });
  const result = await page.evaluate(() => {
    const input = `
      <script nonce="stolen">location.href='https://evil.invalid'</script>
      <meta http-equiv="refresh" content="0;url=https://evil.invalid">
      <base href="https://evil.invalid/">
      <link rel="stylesheet" href="https://evil.invalid/a.css">
      <iframe src="https://evil.invalid"></iframe>
      <object data="https://evil.invalid"></object>
      <form action="https://evil.invalid"><div id="form-child">保留内容</div></form>
      <main data-ai-block-id="overview" onclick="location.href='https://evil.invalid'">
        <a id="external-link" href="https://evil.invalid" target="_top" ping="https://evil.invalid">外链</a>
        <a id="fragment-link" href="#local-section">页内链接</a>
        <img id="external-image" src="https://evil.invalid/a.png" onerror="alert(1)" nonce="x">
        <img id="data-image" src="data:image/png;base64,iVBORw0KGgo=">
        <div id="unsafe-style" style="color:red;background:url(https://evil.invalid/a.png)"></div>
        <div id="safe-style" style="color: red"></div>
        <svg viewBox="0 0 10 10" onload="alert(1)">
          <defs><path id="local-shape" d="M0 0h10v10z"/></defs>
          <use id="local-use" href="#local-shape"/>
          <a id="svg-external" href="https://evil.invalid"><circle r="4"/></a>
          <animate attributeName="href" to="https://evil.invalid"/>
          <foreignObject><meta http-equiv="refresh" content="0;url=https://evil.invalid"></foreignObject>
        </svg>
        <canvas id="free-canvas"></canvas>
        <section id="local-section">内容</section>
      </main>`;
    const sanitized = AiHtmlSandboxModule.sanitizeAiHtmlMarkup(input);
    const template = document.createElement('template');
    template.innerHTML = sanitized;
    const root = template.content;
    return {
      sanitized,
      forbiddenTags: root.querySelectorAll('script,meta,base,link,iframe,object,embed,form,animate,foreignObject').length,
      eventAttributes: [...root.querySelectorAll('*')].flatMap((element) => [...element.attributes]).filter((attribute) => attribute.name.toLowerCase().startsWith('on')).length,
      formChildText: root.querySelector('#form-child')?.textContent,
      blockId: root.querySelector('main')?.getAttribute('data-ai-block-id'),
      externalHref: root.querySelector('#external-link')?.getAttribute('href'),
      externalTarget: root.querySelector('#external-link')?.getAttribute('target'),
      fragmentHref: root.querySelector('#fragment-link')?.getAttribute('href'),
      externalImage: root.querySelector('#external-image')?.getAttribute('src'),
      dataImage: root.querySelector('#data-image')?.getAttribute('src'),
      imageNonce: root.querySelector('#external-image')?.getAttribute('nonce'),
      unsafeStyle: root.querySelector('#unsafe-style')?.getAttribute('style'),
      safeStyle: root.querySelector('#safe-style')?.getAttribute('style'),
      localUse: root.querySelector('#local-use')?.getAttribute('href'),
      svgExternal: root.querySelector('#svg-external')?.getAttribute('href'),
      canvasPresent: Boolean(root.querySelector('#free-canvas')),
    };
  });

  assert.equal(result.forbiddenTags, 0);
  assert.equal(result.eventAttributes, 0);
  assert.equal(result.formChildText, '保留内容');
  assert.equal(result.blockId, 'overview');
  assert.equal(result.externalHref, null);
  assert.equal(result.externalTarget, null);
  assert.equal(result.fragmentHref, '#local-section');
  assert.equal(result.externalImage, null);
  assert.match(result.dataImage, /^data:image\/png;base64,/);
  assert.equal(result.imageNonce, null);
  assert.equal(result.unsafeStyle, null);
  assert.match(result.safeStyle, /color:\s*red/i);
  assert.equal(result.localUse, '#local-shape');
  assert.equal(result.svgExternal, null);
  assert.equal(result.canvasPresent, true);
} finally {
  await page.close();
  await browser.close();
  await rm(outdir, { recursive: true, force: true });
}

console.log('ai html markup sanitizer tests passed');
