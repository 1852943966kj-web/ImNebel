import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const rootDir = resolve('.');
const outputDir = join(rootDir, 'apps', 'shared', 'public', 'dashboard-templates', 'backgrounds');
const chromePath = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const assets = [
  {
    source: join(rootDir, 'BI模版', '背景图1.png'),
    output: join(outputDir, 'business-mist-light.webp'),
  },
  {
    source: join(rootDir, 'BI模版', '背景图.png'),
    output: join(outputDir, 'tmall-command-screen.webp'),
  },
];

function decodeWebpDataUrl(dataUrl) {
  const match = /^data:image\/webp;base64,(.+)$/s.exec(dataUrl);
  if (!match) throw new Error('Canvas did not return a WebP data URL');
  return Buffer.from(match[1], 'base64');
}

const browser = await chromium.launch(
  existsSync(chromePath)
    ? { headless: true, executablePath: chromePath }
    : { headless: true },
);

try {
  await mkdir(outputDir, { recursive: true });
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><body></body></html>');

  for (const asset of assets) {
    const source = await readFile(asset.source);
    const sourceDataUrl = `data:image/png;base64,${source.toString('base64')}`;
    const converted = await page.evaluate(async (dataUrl) => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas 2D context is unavailable');
      context.drawImage(image, 0, 0);
      return {
        dataUrl: canvas.toDataURL('image/webp', 0.92),
        width: image.naturalWidth,
        height: image.naturalHeight,
      };
    }, sourceDataUrl);
    const output = decodeWebpDataUrl(converted.dataUrl);
    await writeFile(asset.output, output);
    const sha256 = createHash('sha256').update(output).digest('hex');
    console.log(`${basename(asset.output)} ${converted.width}x${converted.height} ${sha256}`);
  }
} finally {
  await browser.close();
}
