import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const outdir = resolve('.tmp-dashboard-business-surface-contrast-test');
const outfile = resolve(outdir, 'dashboardThemeRuntime.mjs');

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

try {
  await build({
    entryPoints: [resolve('apps/shared/dashboardThemeRuntime.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });

  const { resolveDashboardThemeRuntime } = await import(
    `${pathToFileURL(outfile).href}?v=${Date.now()}`
  );
  const runtime = resolveDashboardThemeRuntime({
    layoutMode: 'business',
    themeId: 'business-mist-light',
  });
  const backgroundImage = String(runtime.canvas.backgroundImage || '');
  assert.equal(backgroundImage, '/dashboard-templates/backgrounds/business-mist-light.webp');

  const assetPath = resolve('apps/shared/public', backgroundImage.replace(/^\//, ''));
  const asset = await readFile(assetPath);
  const imageUrl = `data:image/webp;base64,${asset.toString('base64')}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const page = await browser.newPage();
    const result = await page.evaluate(async ({ imageUrl, textColors, canvasColor }) => {
      const parseHex = (value) => {
        const hex = value.replace('#', '');
        return [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
      };
      const luminance = (rgb) => {
        const channels = rgb
          .map((channel) => channel / 255)
          .map((channel) => channel <= 0.04045
            ? channel / 12.92
            : ((channel + 0.055) / 1.055) ** 2.4);
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
      };
      const contrast = (first, second) => {
        const lighter = Math.max(luminance(first), luminance(second));
        const darker = Math.min(luminance(first), luminance(second));
        return (lighter + 0.05) / (darker + 0.05);
      };
      const image = await new Promise((resolveImage, rejectImage) => {
        const nextImage = new Image();
        nextImage.onload = () => resolveImage(nextImage);
        nextImage.onerror = rejectImage;
        nextImage.src = imageUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const fallback = parseHex(canvasColor);
      const measurements = Object.fromEntries(Object.entries(textColors).map(([name, color]) => [name, {
        foreground: parseHex(color),
        minimumContrast: Number.POSITIVE_INFINITY,
        belowThresholdCount: 0,
      }]));

      for (let offset = 0; offset < pixels.length; offset += 4) {
        const alpha = pixels[offset + 3] / 255;
        const background = [0, 1, 2].map((channel) =>
          pixels[offset + channel] * alpha + fallback[channel] * (1 - alpha));
        for (const measurement of Object.values(measurements)) {
          const ratio = contrast(measurement.foreground, background);
          measurement.minimumContrast = Math.min(measurement.minimumContrast, ratio);
          if (ratio < 4.5) measurement.belowThresholdCount += 1;
        }
      }

      return {
        width: canvas.width,
        height: canvas.height,
        measurements: Object.fromEntries(Object.entries(measurements).map(([name, measurement]) => [name, {
          minimumContrast: measurement.minimumContrast,
          belowThresholdCount: measurement.belowThresholdCount,
        }])),
        sampledPixelCount: pixels.length / 4,
      };
    }, {
      imageUrl,
      textColors: {
        primary: runtime.tokens.text.primary,
        secondary: runtime.tokens.text.secondary,
        muted: runtime.tokens.text.muted,
        metricLabel: runtime.tokens.metric.labelColor,
        legend: runtime.tokens.chart.legend.color,
        legendInactive: runtime.tokens.chart.legend.inactiveColor,
        positive: runtime.tokens.state.positive,
        warning: runtime.tokens.state.warning,
        negative: runtime.tokens.state.negative,
      },
      canvasColor: runtime.canvas.backgroundColor,
    });

    assert.equal(result.sampledPixelCount, result.width * result.height);
    const failures = Object.entries(result.measurements)
      .filter(([, measurement]) => measurement.belowThresholdCount > 0 || measurement.minimumContrast < 4.5)
      .map(([name, measurement]) => ({
        name,
        minimumContrast: Number(measurement.minimumContrast.toFixed(3)),
        belowThresholdCount: measurement.belowThresholdCount,
      }));
    assert.deepEqual(failures, [], `business-mist text contrast failures: ${JSON.stringify(failures)}`);
    console.log(`business surface contrast tests passed (${result.width}x${result.height})`, result.measurements);
  } finally {
    await browser.close();
  }
} finally {
  await rm(outdir, { recursive: true, force: true });
}
