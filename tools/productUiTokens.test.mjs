import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function readRequired(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} 必须存在：${error.message}`);
  }
}

function tokenMap(source) {
  return new Map(
    [...source.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((match) => [match[1], match[2].trim()]),
  );
}

function parseHex(value) {
  const match = /^#([0-9a-f]{6})$/i.exec(value);
  assert.ok(match, `只支持六位十六进制颜色，收到 ${value}`);
  return {
    r: Number.parseInt(match[1].slice(0, 2), 16),
    g: Number.parseInt(match[1].slice(2, 4), 16),
    b: Number.parseInt(match[1].slice(4, 6), 16),
  };
}

function parseColor(value) {
  const hexMatch = /^#([0-9a-f]{6})$/i.exec(value);
  if (hexMatch) {
    return {
      r: Number.parseInt(hexMatch[1].slice(0, 2), 16),
      g: Number.parseInt(hexMatch[1].slice(2, 4), 16),
      b: Number.parseInt(hexMatch[1].slice(4, 6), 16),
      a: 1,
    };
  }
  const rgbaMatch = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/i.exec(value);
  assert.ok(rgbaMatch, `只支持六位十六进制或 rgb/rgba 颜色，收到 ${value}`);
  return {
    r: Number.parseFloat(rgbaMatch[1]),
    g: Number.parseFloat(rgbaMatch[2]),
    b: Number.parseFloat(rgbaMatch[3]),
    a: rgbaMatch[4] === undefined ? 1 : Number.parseFloat(rgbaMatch[4]),
  };
}

function blend(foreground, background) {
  const alpha = foreground.a;
  return {
    r: foreground.r * alpha + background.r * (1 - alpha),
    g: foreground.g * alpha + background.g * (1 - alpha),
    b: foreground.b * alpha + background.b * (1 - alpha),
  };
}

function resolveColor(value, backdrop = '#FFFFFF') {
  const color = parseColor(value);
  if (color.a >= 1) return color;
  return blend(color, parseColor(backdrop));
}

function luminance(color) {
  const channels = [color.r, color.g, color.b].map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrast(foreground, background, backdrop = '#FFFFFF') {
  const resolvedBackground = resolveColor(background, backdrop);
  const resolvedForeground = resolveColor(foreground, background);
  const foregroundLuminance = luminance(resolvedForeground);
  const backgroundLuminance = luminance(resolvedBackground);
  const lighter = Math.max(foregroundLuminance, backgroundLuminance);
  const darker = Math.min(foregroundLuminance, backgroundLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

const tokenPath = 'apps/shared/productUiTokens.css';
const source = await readRequired(tokenPath);
const tokens = tokenMap(source);
const expected = {
  '--product-color-primary': '#079f91',
  '--product-color-positive': '#10a58f',
  '--product-color-warning': '#b8660f',
  '--product-color-danger': '#e7564f',
  '--product-text-positive': '#055f58',
  '--product-text-primary': '#101820',
  '--product-text-secondary': '#4d626a',
  '--product-text-muted': '#5b6f77',
  '--product-surface-page': '#e9fbf8',
  '--product-surface-content': 'rgba(250, 255, 254, 0.72)',
  '--product-border-subtle': 'rgba(121, 174, 169, 0.18)',
  '--product-focus-ring': 'rgba(6, 127, 118, 0.82)',
  '--product-radius-control': '15px',
  '--product-radius-panel': '20px',
  '--product-shadow-panel': '0 10px 24px rgba(24, 103, 96, 0.08)',
};

for (const [name, value] of Object.entries(expected)) {
  assert.equal(tokens.get(name), value, `${name} 必须保持唯一精确值`);
}

for (const textToken of ['--product-text-primary', '--product-text-secondary', '--product-text-muted']) {
  for (const surfaceToken of ['--product-surface-content', '--product-surface-page']) {
    const ratio = contrast(tokens.get(textToken), tokens.get(surfaceToken), tokens.get('--product-surface-page'));
    assert.ok(ratio >= 4.5, `${textToken} 在 ${surfaceToken} 上对比度 ${ratio.toFixed(2)} 低于 4.5:1`);
  }
}

for (const actionToken of [
  '--product-color-primary',
  '--product-color-positive',
  '--product-color-warning',
  '--product-color-danger',
  '--product-focus-ring',
]) {
  const ratio = contrast(tokens.get(actionToken), tokens.get('--product-surface-content'), tokens.get('--product-surface-page'));
  assert.ok(ratio >= 3, `${actionToken} 非文本对比度 ${ratio.toFixed(2)} 低于 3:1`);
}

const positiveTextRatio = contrast(
  tokens.get('--product-text-positive'),
  tokens.get('--product-color-positive-soft'),
  tokens.get('--product-surface-page'),
);
assert.ok(positiveTextRatio >= 4.5, `正向状态文字对比度 ${positiveTextRatio.toFixed(2)} 低于 4.5:1`);

for (const mainPath of ['apps/admin/src/main.ts', 'apps/portal/src/main.ts']) {
  const mainSource = await readRequired(mainPath);
  const imports = mainSource.match(/@shared\/productUiTokens\.css/g) || [];
  assert.equal(imports.length, 1, `${mainPath} 必须且只能导入一次共享 token`);
}

const adminStyle = await readRequired('apps/admin/src/style.css');
assert.ok(
  adminStyle.includes('--color-primary: var(--product-color-primary)')
    && adminStyle.includes('.ant-btn-primary'),
  'Admin 主按钮必须经兼容别名消费共享主色',
);
const portalStyle = await readRequired('apps/portal/src/style.css');
assert.ok(
  portalStyle.includes('background-color: var(--product-color-primary)')
    && portalStyle.includes('border-color: var(--product-color-primary)'),
  'Portal 主按钮必须消费共享主色，不能回退到 Ant Design 默认蓝',
);

const productBrand = await readRequired('apps/shared/components/ProductBrand.vue');
assert.ok(productBrand.includes('三青漆 BI'), '共享品牌必须使用稳定中文产品名');
assert.ok(!productBrand.includes('&#9670;'), '共享品牌不得继续使用菱形字符');
assert.match(
  productBrand,
  /<div[\s\S]*<component[\s\S]*product-brand__name/,
  '品牌副标题必须位于名称标题元素之外，避免读屏把副标题并入 h1',
);
assert.match(
  productBrand,
  /\.product-brand__name\s*\{[\s\S]*?margin:\s*0;/,
  '动态标题元素必须清除浏览器默认外边距，避免品牌语义修复改变登录卡高度',
);

const productPageHeader = await readRequired('apps/shared/components/ProductPageHeader.vue');
for (const snippet of ['breadcrumbs', '<slot name="actions"', 'product-page-header__description']) {
  assert.ok(productPageHeader.includes(snippet), `共享 PageHeader 必须包含 ${snippet}`);
}

for (const loginPath of ['apps/admin/src/views/LoginView.vue', 'apps/portal/src/views/LoginView.vue']) {
  const loginSource = await readRequired(loginPath);
  assert.ok(loginSource.includes('ProductBrand'), `${loginPath} 必须使用共享品牌`);
  assert.ok(loginSource.includes('内部看板发布与管理平台'), `${loginPath} 必须共享副标题`);
  assert.ok(!loginSource.includes('&#9670;'), `${loginPath} 不得使用字符 Logo`);
}

console.log('product UI token contract passed');
