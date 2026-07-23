import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function readSource(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return '';
    throw error;
  }
}

function assertBackgroundBeforeWidgets(source, widgetMarker, surfaceName) {
  const backgroundIndex = source.indexOf('<DashboardCanvasBackground');
  const widgetIndex = source.indexOf(widgetMarker);

  assert.ok(backgroundIndex >= 0, `${surfaceName} 必须渲染共享画布背景层`);
  assert.ok(widgetIndex >= 0, `${surfaceName} 必须保留数据组件渲染入口`);
  assert.ok(backgroundIndex < widgetIndex, `${surfaceName} 背景层必须位于数据组件之前`);

  const backgroundTag = source.slice(backgroundIndex, widgetIndex);
  assert.match(backgroundTag, /<DashboardCanvasBackground[\s\S]*?\/>/);
  for (const prop of [
    'background-color',
    'background-image',
    'background-fit',
    'background-position',
    'background-image-height',
    'background-overlay',
  ]) {
    assert.match(backgroundTag, new RegExp(`:${prop}=`), `${surfaceName} 缺少 ${prop} 背景参数`);
  }
}

const [
  backgroundSource,
  adminViteSource,
  portalViteSource,
  adminTypesSource,
  editorSource,
  previewSource,
  rendererSource,
  portalSource,
] = await Promise.all([
  readSource('apps/shared/components/DashboardCanvasBackground.vue'),
  readSource('apps/admin/vite.config.ts'),
  readSource('apps/portal/vite.config.ts'),
  readSource('apps/admin/src/types/dashboard-center.ts'),
  readSource('apps/admin/src/views/dashboard-center/DashboardEditorView.vue'),
  readSource('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue'),
  readSource('apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue'),
  readSource('apps/portal/src/views/portal/PortalDashboardView.vue'),
]);

for (const [source, surfaceName] of [
  [adminViteSource, 'Admin'],
  [portalViteSource, 'Portal'],
]) {
  assert.match(
    source,
    /publicDir:\s*resolve\(__dirname,\s*['"]\.\.\/shared\/public['"]\)/,
    `${surfaceName} 必须从共享 public 目录提供模板资产`,
  );
}

assert.match(adminTypesSource, /backgroundFit\?:\s*['"]cover['"]\s*\|\s*['"]contain['"]\s*\|\s*['"]fill['"]/);
assert.match(adminTypesSource, /backgroundPosition\?:\s*string/);
assert.match(adminTypesSource, /backgroundImageHeight\?:\s*number\s*\|\s*null/);
assert.match(adminTypesSource, /backgroundOverlay\?:\s*string\s*\|\s*null/);

for (const [source, surfaceName] of [
  [editorSource, '看板编辑器'],
  [rendererSource, '管理预览共享渲染器'],
]) {
  assert.match(
    source,
    /import\s+DashboardCanvasBackground\s+from\s+['"]@shared\/components\/DashboardCanvasBackground\.vue['"]/,
    `${surfaceName} 必须导入共享画布背景层`,
  );
}

assert.match(
  previewSource,
  /import\s+DashboardCanvasRenderer\s+from\s+['"]\.\/DashboardCanvasRenderer\.vue['"]/,
  '管理预览必须使用共享画布渲染器',
);
assert.match(previewSource, /<DashboardCanvasRenderer\b/);

assertBackgroundBeforeWidgets(editorSource, '<EditorComponentWrapper', '看板编辑器');
assertBackgroundBeforeWidgets(rendererSource, 'v-for="comp in components"', '管理预览共享渲染器');

assert.doesNotMatch(
  portalSource,
  /DashboardCanvasBackground/,
  '门户阅读态不得重新引入固定画布背景层',
);
assert.match(
  portalSource,
  /<div\s+v-else\s+ref="previewBodyRef"\s+class="portal-reading-shell"\s+:style="readingShellStyle">[\s\S]*?portal-presentation-stage[\s\S]*?portal-presentation-canvas/,
  '门户必须在继承发布背景语义的 reading shell 内渲染发布画布舞台',
);
assert.match(
  portalSource,
  /const readingShellStyle = computed\(\(\) => \(\{[\s\S]*?backgroundColor:[\s\S]*?backgroundImage:[\s\S]*?backgroundSize:[\s\S]*?backgroundPosition:/,
  '门户阅读态必须继承背景色、背景图、适配和定位语义',
);

assert.match(backgroundSource, /<img\b/);
assert.match(backgroundSource, /@error=/);
assert.match(backgroundSource, /objectFit:/);
assert.match(backgroundSource, /objectPosition:/);
assert.match(backgroundSource, /backgroundColor:\s*props\.backgroundOverlay/);
assert.match(backgroundSource, /背景资源不可用/);
assert.match(backgroundSource, /pointer-events:\s*none/);
assert.doesNotMatch(backgroundSource, /pointer-events:\s*auto/);
assert.doesNotMatch(backgroundSource, /(?:linear|radial)-gradient\(/);
assert.match(backgroundSource, /dashboard-canvas-background__image[\s\S]*?z-index:\s*0/);
assert.match(backgroundSource, /dashboard-canvas-background__overlay[\s\S]*?z-index:\s*1/);
assert.match(backgroundSource, /dashboard-canvas-background__failure[\s\S]*?z-index:\s*2/);

assert.match(editorSource, /\.canvas-grid\s+:deep\(\.editor-component\)\s*\{[^}]*z-index:\s*3/s);
assert.match(rendererSource, /\.dashboard-canvas-renderer__widget\s*\{[^}]*z-index:\s*3/s);
assert.match(portalSource, /\.portal-widget-card\s*\{[^}]*z-index:\s*3/s);
assert.doesNotMatch(portalSource, /\.preview-widget/);

console.log('dashboard template canvas appearance tests passed');
