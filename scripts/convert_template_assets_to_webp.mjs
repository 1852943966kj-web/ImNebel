import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const rootDir = resolve('.');
const sourceDir = join(rootDir, 'artifacts', 'template-assets-source');
const outputDir = join(rootDir, 'apps', 'shared', 'public', 'dashboard-templates', 'backgrounds');
const chromePath = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const assets = [
  { name: 'commerce-command-dark', width: 1920, height: 1080 },
  { name: 'company-command-dark', width: 1920, height: 1080 },
  { name: 'media-command-dark', width: 1920, height: 1080 },
  { name: 'platform-operations-header', width: 1920, height: 160 },
];

function decodeDataUrl(dataUrl) {
  const match = /^data:image\/webp;base64,(.+)$/s.exec(dataUrl);
  if (!match) throw new Error('Canvas did not return a WebP data URL');
  return Buffer.from(match[1], 'base64');
}

const launchOptions = existsSync(chromePath)
  ? { headless: true, executablePath: chromePath }
  : { headless: true };
const browser = await chromium.launch(launchOptions);

try {
  await mkdir(outputDir, { recursive: true });
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><body></body></html>');

  for (const asset of assets) {
    const sourcePath = join(sourceDir, `${asset.name}.png`);
    const source = await readFile(sourcePath);
    const sourceDataUrl = `data:image/png;base64,${source.toString('base64')}`;
    const webpDataUrl = await page.evaluate(async ({ dataUrl, width, height }) => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas 2D context is unavailable');
      context.drawImage(image, 0, 0, width, height);
      return canvas.toDataURL('image/webp', 0.88);
    }, { dataUrl: sourceDataUrl, width: asset.width, height: asset.height });

    const output = decodeDataUrl(webpDataUrl);
    const outputPath = join(outputDir, `${asset.name}.webp`);
    await writeFile(outputPath, output);
    const sha256 = createHash('sha256').update(output).digest('hex');
    console.log(`${asset.name}.webp ${asset.width}x${asset.height} ${sha256}`);
  }
} finally {
  await browser.close();
}
