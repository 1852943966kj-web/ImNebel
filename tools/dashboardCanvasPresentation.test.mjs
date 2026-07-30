import assert from 'node:assert/strict';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = resolve('.tmp-dashboard-canvas-presentation-test');
const outfile = resolve(outdir, 'dashboardCanvasPresentation.mjs');
const readingViewportOutfile = resolve(outdir, 'dashboardReadingViewport.mjs');

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

try {
  await build({
    entryPoints: [resolve('apps/shared/dashboardCanvasPresentation.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });
  await build({
    entryPoints: [resolve('apps/shared/dashboardReadingViewport.ts')],
    outfile: readingViewportOutfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });

  const {
    resolveDashboardComponentFrame,
    resolveDashboardCanvasFitScale,
    resolveDashboardCanvasPresentation,
  } = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
  const {
    resolveDashboardContentBounds,
    resolveDashboardReadingViewport,
  } = await import(`${pathToFileURL(readingViewportOutfile).href}?v=${Date.now()}`);

  assert.deepEqual(
    resolveDashboardContentBounds([
      { x: 320, y: 120, width: 800, height: 420 },
      { x: 1040, y: 500, width: 480, height: 380 },
    ], { width: 1920, height: 1080 }),
    { x: 320, y: 120, width: 1200, height: 760 },
    '阅读态内容边界必须来自全部可见组件 frame 的并集',
  );

  const fullReading = resolveDashboardReadingViewport({
    canvas: { width: 1920, height: 1080 },
    contentBounds: { x: 0, y: 0, width: 1920, height: 1020 },
    viewport: { width: 1900, height: 990 },
    logicalPadding: 10,
  });
  assert.equal(fullReading.clipsContent, false);
  assert.equal(fullReading.distortsContent, false);
  assert.ok(fullReading.scale > 0.94);
  assert.ok(fullReading.unused.bottom < 12);

  const offsetReading = resolveDashboardReadingViewport({
    canvas: { width: 1920, height: 1080 },
    contentBounds: { x: 320, y: 120, width: 1200, height: 760 },
    viewport: { width: 1600, height: 900 },
    logicalPadding: 10,
  });
  assert.ok(offsetReading.scale > 1);
  assert.equal(offsetReading.clipsContent, false);

  const extremeReading = resolveDashboardReadingViewport({
    canvas: { width: 1920, height: 1080 },
    contentBounds: { x: 0, y: 0, width: 1920, height: 1080 },
    viewport: { width: 1280, height: 700 },
    logicalPadding: 10,
  });
  assert.equal(extremeReading.scaleX, extremeReading.scaleY);
  assert.equal(extremeReading.clipsContent, false);

  assert.deepEqual(
    resolveDashboardContentBounds([], { width: 1920, height: 1080 }),
    { x: 0, y: 0, width: 1920, height: 1080 },
    '空组件页面必须退回完整设计画布，仍生成 camera 与发布背景',
  );
  assert.deepEqual(
    resolveDashboardContentBounds([
      { x: 1800, y: 100, width: 400, height: 240 },
    ], { width: 1920, height: 1080 }),
    { x: 1800, y: 100, width: 400, height: 240 },
    '越过 authored canvas 的历史 frame 也必须完整进入 camera 边界，不能先裁到 canvas',
  );

  const boundaryFixtures = [
    { name: 'full', frames: [{ x: 0, y: 0, width: 1920, height: 1080 }] },
    { name: 'offset', frames: [{ x: 320, y: 120, width: 1200, height: 760 }] },
    { name: 'wide', frames: [{ x: 0, y: 360, width: 1920, height: 220 }] },
    { name: 'tall', frames: [{ x: 760, y: 0, width: 400, height: 1080 }] },
    { name: 'empty', frames: [] },
  ];
  for (const testViewport of [
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    for (const fixture of boundaryFixtures) {
      const bounds = resolveDashboardContentBounds(fixture.frames, { width: 1920, height: 1080 });
      const solved = resolveDashboardReadingViewport({
        canvas: { width: 1920, height: 1080 },
        contentBounds: bounds,
        viewport: testViewport,
      });
      const expectedScale = Math.min(
        testViewport.width / bounds.width,
        testViewport.height / bounds.height,
      );
      assert.ok(
        Math.abs(solved.scale - expectedScale) <= 1e-9,
        `${testViewport.width}x${testViewport.height} ${fixture.name} 必须取得数学最大等比 scale`,
      );
      assert.equal(solved.scaleX, solved.scaleY, `${fixture.name} 不得非等比拉伸`);
      assert.ok(solved.visualBounds.x >= -1e-9 && solved.visualBounds.y >= -1e-9, `${fixture.name} 左上不得裁切`);
      assert.ok(
        solved.visualBounds.x + solved.visualBounds.width <= testViewport.width + 1e-9
          && solved.visualBounds.y + solved.visualBounds.height <= testViewport.height + 1e-9,
        `${fixture.name} 右下不得裁切`,
      );
    }
  }

  assert.deepEqual(
    resolveDashboardComponentFrame(
      { id: 'chart_dense', x: 48, y: 27, sizeX: 29, sizeY: 23 },
      10,
    ),
    { left: 960, top: 540, width: 580, height: 460 },
    '编辑器、预览和门户必须共用同一网格 frame 解析器',
  );

  const canvasStyle = {
    width: 1920,
    height: 1080,
    grid: 10,
    backgroundColor: '#f8fafc',
    backgroundImage: null,
  };
  const components = [
    { id: 'combo-main', innerType: 'chart', x: 0, y: 9, sizeX: 48, sizeY: 20 },
    { id: 'rank-main', innerType: 'chart', x: 48, y: 9, sizeX: 24, sizeY: 20 },
    { id: 'filter-main', innerType: 'filter', x: 72, y: 0, sizeX: 24, sizeY: 8 },
  ];
  const viewport = { width: 1400, height: 760 };

  const fitScale = resolveDashboardCanvasFitScale({
    canvasWidth: canvasStyle.width,
    canvasHeight: canvasStyle.height,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    horizontalPadding: 24,
    verticalPadding: 24,
    minScale: 0.22,
    maxScale: 1,
  });
  const presentation = resolveDashboardCanvasPresentation({
    canvasStyle,
    components,
    viewport,
    layoutMode: 'canvas',
    fitPadding: 24,
    minScale: 0.22,
    maxScale: 1,
  });

  assert.equal(
    Math.abs(presentation.scale - fitScale) < 0.000001,
    true,
    '共享 presentation 的 scale 必须与共享 fit-scale 函数一致',
  );
  assert.deepEqual(
    presentation.stageStyle,
    {
      width: `${Math.round(canvasStyle.width * presentation.scale)}px`,
      height: `${Math.round(canvasStyle.height * presentation.scale)}px`,
    },
    'stage 必须表达缩放后的视觉占位尺寸',
  );
  assert.deepEqual(
    presentation.canvasStyle,
    {
      width: '1920px',
      height: '1080px',
      transform: `translate(0px, 0px) scale(${presentation.scale})`,
      transformOrigin: 'top left',
      color: 'inherit',
    },
    'canvas 必须保留逻辑尺寸，只通过 camera transform 进行视觉缩放且不重复绘制背景',
  );
  assert.deepEqual(
    presentation.widgets.map((widget) => ({
      id: widget.id,
      frame: widget.frame,
      runtimeContainer: widget.runtimeContainer,
      runtimePresentation: widget.runtimePresentation,
    })),
    [
      {
        id: 'combo-main',
        frame: { left: 0, top: 180, width: 960, height: 400 },
        runtimeContainer: { width: 960, height: 400, density: 'normal' },
        runtimePresentation: { enabled: true, renderScale: 1, fontWeight: 650 },
      },
      {
        id: 'rank-main',
        frame: { left: 960, top: 180, width: 480, height: 400 },
        runtimeContainer: { width: 480, height: 400, density: 'normal' },
        runtimePresentation: { enabled: true, renderScale: 1, fontWeight: 650 },
      },
      {
        id: 'filter-main',
        frame: { left: 1440, top: 0, width: 480, height: 160 },
        runtimeContainer: { width: 480, height: 160, density: 'normal' },
        runtimePresentation: { enabled: true, renderScale: 1, fontWeight: 650 },
      },
    ],
    'widget frame 和 runtime container 必须来自同一套逻辑网格，不能按端侧视觉像素二次解释',
  );

  const forcedPresentation = resolveDashboardCanvasPresentation({
    canvasStyle,
    components,
    viewport: { width: 9999, height: 9999 },
    layoutMode: 'canvas',
    scaleOverride: 0.5,
    minScale: 0.22,
    maxScale: 1,
  });
  assert.equal(forcedPresentation.scale, 0.5, '管理端已有外部预览 scale 时，共享 resolver 必须支持直接复用，不能二次 fit');
  assert.deepEqual(
    forcedPresentation.stageStyle,
    { width: '960px', height: '540px' },
    'scaleOverride 下 stage 只反映指定缩放，不受 viewport 再次压缩',
  );
  assert.deepEqual(
    forcedPresentation.widgets.map(({ runtimeContainer, runtimePresentation }) => ({ runtimeContainer, runtimePresentation })),
    presentation.widgets.map(({ runtimeContainer, runtimePresentation }) => ({ runtimeContainer, runtimePresentation })),
    '外层画布 scale 不得改变 widget 的逻辑容器或运行时几何输入',
  );

  const optimizedComponents = [
    { id: 'offset-a', innerType: 'chart', x: 16, y: 6, sizeX: 40, sizeY: 21 },
    { id: 'offset-b', innerType: 'chart', x: 52, y: 25, sizeX: 24, sizeY: 19 },
  ];
  const optimizedPresentation = resolveDashboardCanvasPresentation({
    canvasStyle,
    components: optimizedComponents,
    viewport: { width: 1600, height: 900 },
    layoutMode: 'canvas',
    framing: 'optimize',
    fitPadding: 10,
    minScale: 0.22,
    maxScale: 1,
  });
  assert.ok(optimizedPresentation.scale > 1, '阅读态必须能放大偏移且较小的内容边界，而不是被设计画布或 maxScale=1 限制');
  assert.deepEqual(
    optimizedPresentation.camera.sourceBounds,
    { x: 310, y: 110, width: 1220, height: 780 },
    '阅读态 camera 必须基于可见组件并集与逻辑留白，而不是完整设计画布',
  );
  assert.deepEqual(
    optimizedPresentation.viewportStyle,
    { width: '100%', height: '100%', overflow: 'hidden', color: 'inherit' },
    '阅读态根节点必须占满唯一可用视口并负责裁切设计画布外部区域',
  );
  assert.equal(
    optimizedPresentation.canvasStyle.transform,
    `translate(${optimizedPresentation.camera.offsetX}px, ${optimizedPresentation.camera.offsetY}px) scale(${optimizedPresentation.camera.scale})`,
    '内层逻辑画布必须只消费共享 camera transform',
  );
  assert.deepEqual(
    optimizedPresentation.widgets.map((widget) => widget.frame),
    [
      { left: 320, top: 120, width: 800, height: 420 },
      { left: 1040, top: 500, width: 480, height: 380 },
    ],
    '优化阅读 framing 只能改变 camera，不能改变已发布组件 frame',
  );
  const emptyPresentation = resolveDashboardCanvasPresentation({
    canvasStyle,
    components: [],
    viewport: { width: 1280, height: 720 },
    framing: 'optimize',
  });
  assert.deepEqual(emptyPresentation.camera.sourceBounds, { x: 0, y: 0, width: 1920, height: 1080 });
  assert.equal(emptyPresentation.camera.scale, 2 / 3, '空页也必须生成完整画布 camera');

  const editorComponentSource = await readFile(resolve('apps/admin/src/editor-components/canvas/EditorComponent.vue'), 'utf8');
  const sharedRendererSource = await readFile(resolve('apps/shared/components/DashboardCanvasPresentationRenderer.vue'), 'utf8');
  assert.match(editorComponentSource, /resolveDashboardComponentFrame/, '编辑器必须使用共享 frame 解析器');
  assert.match(editorComponentSource, /data-dashboard-logical-frame/, '编辑器必须暴露逻辑 frame 验收证据');
  assert.match(sharedRendererSource, /data-dashboard-logical-frame/, '共享画布必须暴露逻辑 frame 验收证据');
  assert.match(sharedRendererSource, /data-dashboard-camera/, '共享画布根视口必须暴露统一 camera 验收证据');
  assert.match(sharedRendererSource, /data-dashboard-framing/, '共享画布根视口必须暴露 authored\/optimize framing 证据');
  assert.match(sharedRendererSource, /presentation\.viewportStyle/, '共享画布根节点必须消费共享 viewport 样式');
  assert.match(
    sharedRendererSource,
    /DashboardCanvasBackground[\s\S]*dashboard-canvas-presentation__canvas/,
    '背景必须由根 viewport 单独拥有，逻辑 canvas 内只渲染 widgets',
  );
  assert.match(
    sharedRendererSource,
    /data-dashboard-refresh-indicator="compact"/,
    '联动刷新状态必须暴露可验收的紧凑标记，不能用长文本覆盖指标值',
  );
  assert.doesNotMatch(
    sharedRendererSource,
    />\s*<span><\/span>正在联动更新\s*</,
    '联动刷新提示不得把可见长文本叠在图表或指标卡内容上',
  );

  const previewSource = await readFile(resolve('apps/shared/dashboardPreviewLayout.ts'), 'utf8');
  assert.match(
    previewSource,
    /resolveDashboardCanvasFitScale/,
    'resolveDashboardPreviewScale 必须委托共享 fit-scale 函数，不能保留第二套缩放公式',
  );

  const adminRendererSource = await readFile(resolve('apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue'), 'utf8');
  assert.match(
    adminRendererSource,
    /DashboardCanvasPresentationRenderer/,
    '管理端预览承载器必须复用共享画布承载组件',
  );
  assert.doesNotMatch(
    adminRendererSource,
    /function\s+widgetStyle|const\s+workbenchStyle|const\s+renderCanvasStyle/,
    '管理端预览承载器不得继续保留本地 canvas/widget frame 规则',
  );
  const adminPreviewSource = await readFile(resolve('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue'), 'utf8');
  assert.match(
    adminPreviewSource,
    /:framing="previewActualSize\s*\?\s*['"]authored['"]\s*:\s*['"]optimize['"]"/,
    '管理阅读预览必须在适应 camera 与 1:1 authored 检查之间复用共享 framing',
  );
  assert.doesNotMatch(adminPreviewSource, /previewCanvasScale/, '管理阅读预览不得在页面层保留第二套 scale 计算');
  assert.match(
    adminPreviewSource,
    /DashboardCanvasRenderer[\s\S]*?<a-empty\s+v-if="currentComponents\.length === 0"/,
    '管理预览空页必须保留共享 renderer，只把空态作为 overlay',
  );

  const portalSource = await readFile(resolve('apps/portal/src/views/portal/PortalDashboardView.vue'), 'utf8');
  assert.match(
    portalSource,
    /DashboardCanvasPresentationRenderer/,
    '门户阅读页必须复用共享画布承载器',
  );
  assert.match(portalSource, /:layout-mode="portalCanvasLayoutMode"/, '门户必须由显式阅读模式选择共享 adaptive/canvas 路径');
  assert.match(portalSource, /:framing="portalCanvasFraming"/, '门户必须由显式阅读模式选择 authored framing');
  assert.match(portalSource, /:scale-override="portalCanvasScaleOverride"/, '门户 authored 路径必须能锁定 1:1，而不是继续缩小文字');
  assert.match(
    portalSource,
    /DashboardCanvasPresentationRenderer[\s\S]*?<a-empty\s+v-if="currentComponents\.length === 0"/,
    '门户空页必须保留共享 renderer，只把空态作为 overlay',
  );
  assert.doesNotMatch(
    portalSource,
    /presentationStageStyle|presentationCanvasStyle|presentationWidgetStyle|componentPixelSize/,
    '门户阅读页不得保留第二套 canvas/widget frame 规则',
  );

  const parityQaSource = await readFile(resolve('tools/dashboardCanvasPresentationParityQa.mjs'), 'utf8');
  assert.match(parityQaSource, /async function login\(/, '真实页面 parity QA 必须先登录，避免停在登录页后误判无图表');
  assert.match(parityQaSource, /addInitScript[\s\S]*accessToken/, '真实页面 parity QA 必须给管理端和门户端注入访问 token');

  console.log('dashboard canvas presentation tests passed');
} finally {
  await rm(outdir, { recursive: true, force: true });
}
