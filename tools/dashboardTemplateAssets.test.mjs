import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicRoot = resolve(projectRoot, 'apps/shared/public');
const manifestPath = resolve(publicRoot, 'dashboard-templates/asset-manifest.json');

const expectedBackgrounds = new Map([
  ['/dashboard-templates/backgrounds/business-mist-light.webp', { width: 1295, height: 1214 }],
  ['/dashboard-templates/backgrounds/tmall-command-screen.webp', { width: 1672, height: 941 }],
  ['/dashboard-templates/backgrounds/commerce-command-dark.webp', { width: 1920, height: 1080 }],
  ['/dashboard-templates/backgrounds/company-command-dark.webp', { width: 1920, height: 1080 }],
  ['/dashboard-templates/backgrounds/media-command-dark.webp', { width: 1920, height: 1080 }],
  ['/dashboard-templates/backgrounds/platform-operations-header.webp', { width: 1920, height: 160 }],
]);
const templateIds = [
  'product-operations-overview',
  'omnichannel-business-monitor',
  'management-overview',
  'organization-talent-landscape',
  'content-growth-analysis',
  'media-command-center',
  'ecommerce-operations-command',
  'platform-operations-overview',
];
const reportPageIds = ['overview', 'platform-sales', 'refund-analysis', 'product-sales'];
const expectedThumbnails = new Map([
  ...templateIds.map((templateId) => [
    `/dashboard-templates/thumbnails/${templateId}.png`,
    { width: 640, height: 360 },
  ]),
  ...reportPageIds.map((pageId) => [
    `/dashboard-templates/thumbnails/platform-operations-overview-${pageId}.png`,
    { width: 640, height: 360 },
  ]),
]);

async function readRequiredFile(path, label) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error?.code === 'ENOENT') assert.fail(`缺少${label}: ${path}`);
    throw error;
  }
}

function readUInt24LE(buffer, offset) {
  return buffer[offset] | (buffer[offset + 1] << 8) | (buffer[offset + 2] << 16);
}

function parseWebpSize(buffer) {
  assert.ok(buffer.length >= 30, 'WebP 文件过短');
  assert.equal(buffer.toString('ascii', 0, 4), 'RIFF', '资源必须包含 RIFF 头');
  assert.equal(buffer.toString('ascii', 8, 12), 'WEBP', '资源必须是 WebP');

  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkType = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const dataOffset = offset + 8;
    assert.ok(dataOffset + chunkSize <= buffer.length, `WebP ${chunkType} 块越界`);

    if (chunkType === 'VP8X') {
      assert.ok(chunkSize >= 10, 'VP8X 块长度无效');
      return {
        width: readUInt24LE(buffer, dataOffset + 4) + 1,
        height: readUInt24LE(buffer, dataOffset + 7) + 1,
      };
    }

    if (chunkType === 'VP8 ') {
      assert.ok(chunkSize >= 10, 'VP8 块长度无效');
      assert.deepEqual(
        [...buffer.subarray(dataOffset + 3, dataOffset + 6)],
        [0x9d, 0x01, 0x2a],
        'VP8 帧同步码无效',
      );
      return {
        width: buffer.readUInt16LE(dataOffset + 6) & 0x3fff,
        height: buffer.readUInt16LE(dataOffset + 8) & 0x3fff,
      };
    }

    if (chunkType === 'VP8L') {
      assert.ok(chunkSize >= 5, 'VP8L 块长度无效');
      assert.equal(buffer[dataOffset], 0x2f, 'VP8L 签名无效');
      const bits = buffer.readUInt32LE(dataOffset + 1);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }

    offset = dataOffset + chunkSize + (chunkSize % 2);
  }

  assert.fail('WebP 中缺少 VP8/VP8L/VP8X 图像块');
}

function parsePngSize(buffer) {
  assert.ok(buffer.length >= 24, 'PNG 文件过短');
  assert.deepEqual(
    [...buffer.subarray(0, 8)],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    '资源必须包含 PNG 签名',
  );
  assert.equal(buffer.toString('ascii', 12, 16), 'IHDR', 'PNG 首块必须是 IHDR');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function assetFilePath(assetPath) {
  assert.match(assetPath, /^\/dashboard-templates\//, '资源路径必须位于 /dashboard-templates/');
  assert.doesNotMatch(assetPath, /:\/\/|data:/i, '资源路径不能使用外链或 data URL');
  assert.ok(!assetPath.split('/').includes('..'), '资源路径不能向上穿越目录');
  return resolve(publicRoot, `.${assetPath}`);
}

const sourceFiles = new Map();
for (const [assetPath] of expectedBackgrounds) {
  sourceFiles.set(
    assetPath,
    await readRequiredFile(assetFilePath(assetPath), '背景资源文件'),
  );
}
for (const [assetPath] of expectedThumbnails) {
  sourceFiles.set(
    assetPath,
    await readRequiredFile(assetFilePath(assetPath), '模板缩略图'),
  );
}

const manifestBuffer = await readRequiredFile(manifestPath, '资源清单');
const manifest = JSON.parse(manifestBuffer.toString('utf8'));
assert.equal(manifest.version, 1, '资源清单版本必须为 1');
assert.ok(Array.isArray(manifest.entries), '资源清单必须包含 entries 数组');

const entriesByPath = new Map();
const forbiddenBrands = /dataease|template-site|tableau|power-?bi|qlik|looker|metabase/i;

for (const entry of manifest.entries) {
  assert.equal(typeof entry.path, 'string', '资源条目必须提供 path');
  assetFilePath(entry.path);
  assert.doesNotMatch(entry.path, forbiddenBrands, `资源文件名不能包含第三方品牌: ${entry.path}`);
  assert.ok(
    entry.origin === 'generated' || entry.origin === 'original',
    `资源来源必须是 generated 或 original: ${entry.path}`,
  );
  assert.equal(entry.license, 'project-original', `资源许可必须是 project-original: ${entry.path}`);
  assert.match(entry.sha256, /^[a-f0-9]{64}$/, `资源必须提供有效 SHA-256: ${entry.path}`);
  assert.ok(Number.isInteger(entry.width) && entry.width > 0, `资源宽度无效: ${entry.path}`);
  assert.ok(Number.isInteger(entry.height) && entry.height > 0, `资源高度无效: ${entry.path}`);
  assert.ok(!entriesByPath.has(entry.path), `资源清单路径重复: ${entry.path}`);
  entriesByPath.set(entry.path, entry);
}

for (const [assetPath, expectedSize] of expectedBackgrounds) {
  const entry = entriesByPath.get(assetPath);
  assert.ok(entry, `资源清单缺少背景条目: ${assetPath}`);
  assert.equal(entry.kind, assetPath.endsWith('header.webp') ? 'page-header' : 'canvas-background');

  const buffer = sourceFiles.get(assetPath);
  const actualSize = parseWebpSize(buffer);
  assert.deepEqual(actualSize, expectedSize, `WebP 尺寸不符合约定: ${assetPath}`);
  assert.deepEqual(
    { width: entry.width, height: entry.height },
    expectedSize,
    `清单尺寸不符合约定: ${assetPath}`,
  );
  assert.equal(
    createHash('sha256').update(buffer).digest('hex'),
    entry.sha256,
    `资源 SHA-256 与清单不一致: ${assetPath}`,
  );
}

for (const [assetPath, expectedSize] of expectedThumbnails) {
  const entry = entriesByPath.get(assetPath);
  assert.ok(entry, `资源清单缺少缩略图条目: ${assetPath}`);
  assert.equal(entry.kind, 'thumbnail', `缩略图类型无效: ${assetPath}`);

  const buffer = sourceFiles.get(assetPath);
  assert.deepEqual(parsePngSize(buffer), expectedSize, `PNG 尺寸不符合约定: ${assetPath}`);
  assert.deepEqual(
    { width: entry.width, height: entry.height },
    expectedSize,
    `缩略图清单尺寸不符合约定: ${assetPath}`,
  );
  assert.equal(
    createHash('sha256').update(buffer).digest('hex'),
    entry.sha256,
    `缩略图 SHA-256 与清单不一致: ${assetPath}`,
  );
}

const outdir = resolve(projectRoot, '.tmp-dashboard-template-assets-test');
const catalogOutfile = resolve(outdir, 'catalog.mjs');
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await build({
  entryPoints: [resolve(projectRoot, 'apps/shared/dashboard-templates/index.ts')],
  outfile: catalogOutfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  loader: { '.json': 'json' },
});
const catalog = await import(`${pathToFileURL(catalogOutfile).href}?v=${Date.now()}`);
for (const template of catalog.DASHBOARD_TEMPLATE_CATALOG) {
  const expectedPath = `/dashboard-templates/thumbnails/${template.id}.png`;
  assert.equal(template.assets.thumbnail, expectedPath, `模板仍在使用缩略图回退: ${template.id}`);
  assert.ok(template.assets.entries.some((entry) => entry.path === expectedPath), `模板资源条目缺少主缩略图: ${template.id}`);
}
const reportTemplate = catalog.getDashboardTemplate('platform-operations-overview');
assert.deepEqual(
  reportTemplate.assets.pageThumbnails,
  Object.fromEntries(reportPageIds.map((pageId) => [
    pageId,
    `/dashboard-templates/thumbnails/platform-operations-overview-${pageId}.png`,
  ])),
  '平台运营总览必须解析四张分页缩略图',
);
await rm(outdir, { recursive: true, force: true });

console.log('dashboard template asset tests passed with 12 real thumbnails');
