import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const rootDir = resolve('.');
const sourceDir = join(rootDir, 'artifacts', 'template-assets-source');
const chromePath = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const assets = [
  { name: 'commerce-command-dark', kind: 'commerce', width: 1920, height: 1080, seed: 7411 },
  { name: 'company-command-dark', kind: 'company', width: 1920, height: 1080, seed: 9137 },
  { name: 'media-command-dark', kind: 'media', width: 1920, height: 1080, seed: 6229 },
  { name: 'platform-operations-header', kind: 'header', width: 1920, height: 160, seed: 3571 },
];

function decodeDataUrl(dataUrl) {
  const match = /^data:image\/png;base64,(.+)$/s.exec(dataUrl);
  if (!match) throw new Error('Canvas did not return a PNG data URL');
  return Buffer.from(match[1], 'base64');
}

const launchOptions = existsSync(chromePath)
  ? { headless: true, executablePath: chromePath }
  : { headless: true };
const browser = await chromium.launch(launchOptions);

try {
  await mkdir(sourceDir, { recursive: true });
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><body></body></html>');

  for (const asset of assets) {
    const dataUrl = await page.evaluate(({ kind, width, height, seed }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas 2D context is unavailable');

      let randomState = seed >>> 0;
      const random = () => {
        randomState = (randomState * 1664525 + 1013904223) >>> 0;
        return randomState / 0x100000000;
      };

      const line = (points, color, lineWidth = 1, close = false) => {
        if (points.length === 0) return;
        context.beginPath();
        context.moveTo(points[0][0], points[0][1]);
        for (let index = 1; index < points.length; index += 1) {
          context.lineTo(points[index][0], points[index][1]);
        }
        if (close) context.closePath();
        context.strokeStyle = color;
        context.lineWidth = lineWidth;
        context.stroke();
      };

      const dot = (x, y, radius, fill) => {
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fillStyle = fill;
        context.fill();
      };

      const drawDarkBase = (top, bottom, gridColor) => {
        const background = context.createLinearGradient(0, 0, width, height);
        background.addColorStop(0, top);
        background.addColorStop(0.52, '#071923');
        background.addColorStop(1, bottom);
        context.fillStyle = background;
        context.fillRect(0, 0, width, height);

        context.lineWidth = 1;
        context.strokeStyle = gridColor;
        for (let x = 40; x < width; x += 80) {
          context.beginPath();
          context.moveTo(x + 0.5, 0);
          context.lineTo(x + 0.5, height);
          context.stroke();
        }
        for (let y = 40; y < height; y += 64) {
          context.beginPath();
          context.moveTo(0, y + 0.5);
          context.lineTo(width, y + 0.5);
          context.stroke();
        }

        const edgeShade = context.createLinearGradient(0, 0, width, 0);
        edgeShade.addColorStop(0, 'rgba(1, 8, 14, 0.62)');
        edgeShade.addColorStop(0.18, 'rgba(1, 8, 14, 0.08)');
        edgeShade.addColorStop(0.5, 'rgba(1, 8, 14, 0)');
        edgeShade.addColorStop(0.82, 'rgba(1, 8, 14, 0.08)');
        edgeShade.addColorStop(1, 'rgba(1, 8, 14, 0.62)');
        context.fillStyle = edgeShade;
        context.fillRect(0, 0, width, height);

        line([[48, 92], [420, 92]], 'rgba(72, 188, 214, 0.22)');
        line([[width - 420, 92], [width - 48, 92]], 'rgba(72, 188, 214, 0.22)');
      };

      const drawCommerce = () => {
        drawDarkBase('#06121b', '#041019', 'rgba(53, 149, 174, 0.035)');
        const centerX = width / 2;
        const centerY = height + 92;
        const radius = 590;

        context.save();
        context.beginPath();
        context.arc(centerX, centerY, radius, Math.PI, Math.PI * 2);
        context.lineTo(centerX + radius, height + 20);
        context.lineTo(centerX - radius, height + 20);
        context.closePath();
        context.clip();

        for (let offset = -0.75; offset <= 0.75; offset += 0.25) {
          context.beginPath();
          context.ellipse(
            centerX,
            centerY,
            radius * Math.max(0.1, Math.cos(offset * Math.PI / 2)),
            radius * 0.2,
            0,
            Math.PI,
            Math.PI * 2,
          );
          context.strokeStyle = 'rgba(54, 214, 234, 0.21)';
          context.lineWidth = 1;
          context.stroke();
        }
        for (let longitude = -0.8; longitude <= 0.8; longitude += 0.2) {
          context.beginPath();
          context.ellipse(
            centerX,
            centerY,
            radius * Math.max(0.08, Math.cos(longitude * Math.PI / 2)),
            radius,
            0,
            Math.PI,
            Math.PI * 2,
          );
          context.strokeStyle = 'rgba(72, 221, 236, 0.2)';
          context.lineWidth = 1;
          context.stroke();
        }
        context.restore();

        context.beginPath();
        context.arc(centerX, centerY, radius, Math.PI, Math.PI * 2);
        context.strokeStyle = 'rgba(89, 231, 241, 0.62)';
        context.lineWidth = 2;
        context.stroke();

        for (let index = 0; index < 9; index += 1) {
          const startX = index < 5 ? -40 : width + 40;
          const endX = 440 + random() * 1040;
          const endY = 770 + random() * 230;
          const controlY = 470 + random() * 170;
          context.beginPath();
          context.moveTo(startX, 830 + random() * 180);
          context.bezierCurveTo(
            width * (index < 5 ? 0.22 : 0.78),
            controlY,
            width * (index < 5 ? 0.42 : 0.58),
            controlY - 40,
            endX,
            endY,
          );
          context.strokeStyle = `rgba(42, 183, 210, ${0.08 + random() * 0.12})`;
          context.lineWidth = 1;
          context.stroke();
          dot(endX, endY, 2, 'rgba(98, 235, 242, 0.68)');
        }
      };

      const drawCompany = () => {
        drawDarkBase('#07131d', '#05111a', 'rgba(75, 142, 183, 0.04)');
        const horizon = 760;
        for (let index = 0; index <= 14; index += 1) {
          const x = index / 14 * width;
          context.beginPath();
          context.moveTo(width / 2 + (x - width / 2) * 0.28, horizon);
          context.lineTo(x, height);
          context.strokeStyle = 'rgba(61, 152, 190, 0.1)';
          context.lineWidth = 1;
          context.stroke();
        }
        for (let index = 0; index < 8; index += 1) {
          const y = horizon + (index / 8) ** 1.7 * (height - horizon);
          line([[0, y], [width, y]], 'rgba(61, 152, 190, 0.09)');
        }

        const drawFrame = (left, top, frameWidth, frameHeight, alpha) => {
          context.strokeStyle = `rgba(79, 190, 218, ${alpha})`;
          context.lineWidth = 1;
          context.strokeRect(left, top, frameWidth, frameHeight);
          line(
            [[left, top], [left + 28, top - 28], [left + frameWidth + 28, top - 28], [left + frameWidth, top]],
            `rgba(79, 190, 218, ${alpha * 0.7})`,
          );
        };

        drawFrame(66, 250, 260, 360, 0.19);
        drawFrame(350, 350, 150, 250, 0.1);
        drawFrame(width - 326, 250, 260, 360, 0.19);
        drawFrame(width - 500, 350, 150, 250, 0.1);

        const levels = [
          { y: 300, xs: [155, width - 155] },
          { y: 430, xs: [90, 230, width - 230, width - 90] },
          { y: 590, xs: [64, 154, 252, width - 252, width - 154, width - 64] },
        ];
        for (let level = 0; level < levels.length; level += 1) {
          for (const x of levels[level].xs) {
            dot(x, levels[level].y, 4, 'rgba(91, 214, 232, 0.7)');
            if (level === 0) continue;
            const parentCandidates = levels[level - 1].xs;
            const parentX = parentCandidates.reduce((best, candidate) => (
              Math.abs(candidate - x) < Math.abs(best - x) ? candidate : best
            ), parentCandidates[0]);
            line(
              [[parentX, levels[level - 1].y], [x, levels[level].y]],
              'rgba(74, 174, 211, 0.2)',
            );
          }
        }
      };

      const drawMedia = () => {
        drawDarkBase('#07131e', '#05121c', 'rgba(65, 139, 181, 0.038)');
        const palette = [
          'rgba(43, 184, 214, 0.28)',
          'rgba(77, 145, 190, 0.23)',
          'rgba(104, 181, 211, 0.18)',
        ];

        for (let index = 0; index < 10; index += 1) {
          const startY = 210 + index * 72;
          const endY = 180 + ((index * 137) % 680);
          context.beginPath();
          context.moveTo(-20, startY);
          context.bezierCurveTo(300, startY - 120, 440, endY + 90, 700, endY);
          context.strokeStyle = palette[index % palette.length];
          context.lineWidth = index % 3 === 0 ? 1.5 : 1;
          context.stroke();

          context.beginPath();
          context.moveTo(width + 20, startY + 30);
          context.bezierCurveTo(width - 300, startY - 70, width - 440, endY + 120, width - 700, endY + 30);
          context.strokeStyle = palette[(index + 1) % palette.length];
          context.lineWidth = 1;
          context.stroke();
        }

        const nodes = [];
        for (let index = 0; index < 24; index += 1) {
          const side = index % 2 === 0 ? 1 : -1;
          nodes.push({
            x: width / 2 + side * (430 + random() * 500),
            y: 600 + random() * 380,
          });
        }
        for (let index = 0; index < nodes.length; index += 1) {
          const node = nodes[index];
          const next = nodes[(index + 5) % nodes.length];
          if ((node.x < width / 2) !== (next.x < width / 2)) continue;
          line([[node.x, node.y], [next.x, next.y]], 'rgba(75, 171, 204, 0.13)');
          dot(node.x, node.y, 2.4, 'rgba(99, 210, 225, 0.62)');
        }

        for (let ring = 0; ring < 5; ring += 1) {
          context.beginPath();
          context.arc(0, height, 150 + ring * 90, Math.PI * 1.5, Math.PI * 2);
          context.strokeStyle = `rgba(59, 181, 211, ${0.18 - ring * 0.02})`;
          context.lineWidth = 1;
          context.stroke();
          context.beginPath();
          context.arc(width, 0, 160 + ring * 90, Math.PI * 0.5, Math.PI);
          context.strokeStyle = `rgba(76, 147, 193, ${0.16 - ring * 0.02})`;
          context.stroke();
        }
      };

      const drawHeader = () => {
        const background = context.createLinearGradient(0, 0, width, 0);
        background.addColorStop(0, '#F8FBFE');
        background.addColorStop(0.46, '#EEF7FC');
        background.addColorStop(1, '#F7FBFE');
        context.fillStyle = background;
        context.fillRect(0, 0, width, height);

        const ribbon = (offsetY, color, amplitude) => {
          context.beginPath();
          context.moveTo(-40, offsetY);
          context.bezierCurveTo(360, offsetY - amplitude, 620, offsetY + amplitude, 980, offsetY);
          context.bezierCurveTo(1320, offsetY - amplitude, 1580, offsetY + amplitude * 0.7, width + 40, offsetY - 8);
          context.lineTo(width + 40, height + 24);
          context.lineTo(-40, height + 24);
          context.closePath();
          context.fillStyle = color;
          context.fill();
        };

        ribbon(112, 'rgba(77, 161, 210, 0.12)', 25);
        ribbon(128, 'rgba(68, 183, 199, 0.1)', 18);
        ribbon(143, 'rgba(103, 150, 205, 0.09)', 14);

        line([[0, 34], [420, 34], [470, 20]], 'rgba(73, 155, 205, 0.18)');
        line([[width - 470, 20], [width - 420, 34], [width, 34]], 'rgba(73, 155, 205, 0.18)');
        context.fillStyle = 'rgba(55, 146, 202, 0.06)';
        context.beginPath();
        context.moveTo(width - 360, 0);
        context.lineTo(width - 180, 0);
        context.lineTo(width - 270, height);
        context.lineTo(width - 470, height);
        context.closePath();
        context.fill();
      };

      if (kind === 'commerce') drawCommerce();
      else if (kind === 'company') drawCompany();
      else if (kind === 'media') drawMedia();
      else drawHeader();

      return canvas.toDataURL('image/png');
    }, asset);

    const buffer = decodeDataUrl(dataUrl);
    const outputPath = join(sourceDir, `${asset.name}.png`);
    await writeFile(outputPath, buffer);
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    console.log(`${asset.name}.png ${asset.width}x${asset.height} ${sha256}`);
  }
} finally {
  await browser.close();
}
