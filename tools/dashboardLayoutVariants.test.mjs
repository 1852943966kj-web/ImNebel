import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-dashboard-layout-variants-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
const outfile = new URL('dashboardLayoutVariants.mjs', outdir);

await build({
  entryPoints: ['apps/shared/dashboardLayoutVariants.ts'],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  applyDashboardLayoutVariant,
  materializeDashboardLayoutVariant,
  selectDashboardLayoutPageId,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

test('读取已保存看板时不得重新物化布局', () => {
  const editorStoreSource = readFileSync('apps/admin/src/stores/dashboardEditor.ts', 'utf8');
  const editorViewSource = readFileSync('apps/admin/src/views/dashboard-center/DashboardEditorView.vue', 'utf8');
  const previewSource = readFileSync('apps/admin/src/views/dashboard-center/DashboardPreviewView.vue', 'utf8');
  const portalSource = readFileSync('apps/portal/src/views/portal/PortalDashboardView.vue', 'utf8');

  const loadConfigSource = editorStoreSource.match(/function loadConfig[\s\S]*?function resetEditor/)?.[0] || '';
  const mergeDefinitionsSource = editorStoreSource.match(/function mergeAnalysisDefinitions[\s\S]*?function setCurComponent/)?.[0] || '';
  const loadEditorDataSource = editorViewSource.match(/async function loadEditorData[\s\S]*?return true;/)?.[0] || '';

  assert.doesNotMatch(loadConfigSource, /materializeDashboardLayoutVariant/, '加载已保存配置时不得重新物化布局');
  assert.doesNotMatch(mergeDefinitionsSource, /materializeDashboardLayoutVariant|applyCurrentLayoutVariantToComponents/, '同步分析定义时不得重新物化布局');
  assert.match(loadEditorDataSource, /store\.loadConfig\(components, canvasStyle/, '编辑器加载必须把已保存组件直接交给 store');
  assert.doesNotMatch(loadEditorDataSource, /clampComponentToCanvas/, '编辑器加载不得在进入 store 前改写已保存几何');
  assert.doesNotMatch(previewSource, /materializeDashboardLayoutVariant/, '管理预览不得重新物化已保存布局');
  assert.doesNotMatch(portalSource, /materializeDashboardLayoutVariant/, '门户不得重新物化已发布布局');
  assert.match(
    previewSource,
    /const previewCanvasRenderMode = computed\(\(\) => ['"]canvas['"](?: as const)?\)/,
    '管理预览必须使用发布 canvas 坐标契约',
  );
});

function chart(id, title, chartType, x, y, sizeX, sizeY) {
  return {
    id,
    componentCode: id,
    innerType: chartType === 'metricCard' ? 'metricCard' : chartType === 'filter' ? 'filter' : 'chart',
    x,
    y,
    sizeX,
    sizeY,
    style: {
      width: sizeX * 20,
      height: sizeY * 20,
      backgroundColor: '#ffffff',
      borderColor: '#e5edf6',
      borderWidth: 1,
      borderStyle: 'solid',
      borderRadius: 8,
      boxShadow: '0 10px 26px rgba(15, 23, 42, 0.08)',
    },
    attr: { isShow: true, isLock: false },
    commonBackground: { backgroundColor: '#ffffff', borderRadius: 8 },
    viewConfig: {
      title,
      chartType: chartType === 'filter' ? undefined : chartType,
      analysisTableId: '3',
      sourceRef: { kind: 'analysisChart', analysisTableId: '3', chartAssetId: `${title}-${chartType}` },
      queryPlanSnapshot: { fingerprint: `${title}-${chartType}`, dimensions: [], measures: [], filters: [], requiredFields: [] },
      dashboardVisualOverrides: { component: { background: '#ffffff' } },
      dashboardOverrides: {
        component: { background: '#ffffff', border: '#e5edf6' },
        visual: { component: { background: '#ffffff' } },
      },
    },
  };
}

const duplicatedTmallFixture = [
  chart('command-store', '店铺销售', 'combo', 28, 0, 38, 16),
  chart('command-staff', '人员销售', 'combo', 28, 16, 38, 19),
  chart('command-category', '品类销售', 'combo', 28, 35, 38, 19),
  chart('command-gauge', '目标完成度', 'gaugeFull', 0, 0, 28, 16),
  chart('command-metric', '销售额', 'metricCard', 66, 0, 17, 16),
  chart('command-rank', '主产品销售额', 'horizontalBar', 0, 16, 28, 38),
  chart('command-spend', '主产品总花费', 'combo', 66, 35, 30, 19),
  chart('command-filter', '筛选器', 'filter', 81, 0, 15, 4),
  chart('business-store', '店铺销售', 'combo', 0, 0, 36, 18),
  chart('business-staff', '人员销售', 'combo', 36, 0, 36, 18),
  chart('business-category', '品类销售', 'combo', 0, 18, 36, 18),
  chart('business-gauge', '目标完成度', 'gaugeFull', 56, 18, 28, 16),
  chart('business-metric', '销售额', 'metricCard', 72, 0, 18, 10),
  chart('business-ratio', '费比', 'metricCard', 36, 20, 18, 10),
  chart('business-spend', '总花费(含短视频)', 'metricCard', 36, 30, 18, 10),
  chart('business-rank', '主产品销售额', 'horizontalBar', 54, 34, 36, 18),
];

function visible(result) {
  return result.components.filter((item) => item.attr?.isShow !== false);
}

function assertNoThemeRoleWrite(component) {
  assert.equal(Object.hasOwn(component.viewConfig?.dashboardVisualOverrides || {}, 'themeRole'), false);
  assert.equal(Object.hasOwn(component.viewConfig?.dashboardOverrides || {}, 'themeRole'), false);
  assert.equal(Object.hasOwn(component.viewConfig?.dashboardOverrides?.visual || {}, 'themeRole'), false);
}

test('大屏布局必须去重并重排为指挥屏原型结构，同时保留分析表引用', () => {
  const result = applyDashboardLayoutVariant({
    layoutMode: 'commandScreen',
    components: duplicatedTmallFixture,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
  });

  const shown = visible(result);
  assert.equal(shown.length, 8);
  assert.deepEqual(
    shown.map((item) => item.viewConfig?.title || item.label),
    ['目标完成度', '店铺销售', '销售额', '筛选器', '主产品销售额', '人员销售', '品类销售', '主产品总花费'],
  );
  assert.deepEqual(
    shown.map((item) => [item.x, item.y, item.sizeX, item.sizeY]),
    [[0, 0, 28, 16], [28, 0, 38, 16], [66, 0, 17, 16], [81, 0, 15, 4], [0, 16, 28, 38], [28, 16, 38, 19], [28, 35, 38, 19], [66, 35, 30, 19]],
  );
  assert.ok(result.components.find((item) => item.id === 'business-store')?.attr?.isShow === false);
  assert.equal(shown.find((item) => item.viewConfig?.title === '店铺销售')?.viewConfig?.analysisTableId, '3');
  assert.equal(shown.find((item) => item.viewConfig?.title === '店铺销售')?.viewConfig?.queryPlanSnapshot?.fingerprint, '店铺销售-combo');
  shown.forEach(assertNoThemeRoleWrite);
  assert.notEqual(shown.find((item) => item.viewConfig?.title === '店铺销售')?.viewConfig?.dashboardVisualOverrides?.component?.background, '#ffffff');
});

test('业务布局必须恢复常规业务结构，而不是继续显示大屏重叠组件', () => {
  const result = applyDashboardLayoutVariant({
    layoutMode: 'business',
    components: duplicatedTmallFixture,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
  });

  const shown = visible(result);
  assert.equal(shown.length, 10);
  assert.deepEqual(
    shown.map((item) => item.viewConfig?.title || item.label),
    ['销售额', '费比', '总花费(含短视频)', '筛选器', '店铺销售', '主产品销售额', '人员销售', '品类销售', '目标完成度', '主产品总花费'],
  );
  assert.deepEqual(
    shown.map((item) => [item.x, item.y, item.sizeX, item.sizeY]),
    [[0, 0, 18, 8], [18, 0, 18, 8], [36, 0, 18, 8], [72, 0, 24, 8], [0, 9, 48, 20], [48, 9, 24, 20], [72, 9, 24, 20], [0, 30, 48, 20], [48, 30, 24, 20], [72, 30, 24, 20]],
  );
  assert.ok(result.components.find((item) => item.id === 'command-store')?.attr?.isShow === false);
  shown.forEach(assertNoThemeRoleWrite);
});

test('布局切换只透传旧主题角色原位置，不得新增或跨层扩散', () => {
  const source = chart('legacy-role-store', '店铺销售', 'bar', 2, 3, 10, 10);
  source.viewConfig.dashboardOverrides = {
    ...source.viewConfig.dashboardOverrides,
    themeRole: 'hero',
  };

  const resolved = visible(applyDashboardLayoutVariant({
    layoutMode: 'business',
    components: [source],
    canvasStyle: { grid: 10 },
  }))[0];

  assert.equal(resolved.viewConfig.dashboardOverrides.themeRole, 'hero');
  assert.equal(Object.hasOwn(resolved.viewConfig.dashboardVisualOverrides || {}, 'themeRole'), false);
  assert.equal(Object.hasOwn(resolved.viewConfig.dashboardOverrides.visual || {}, 'themeRole'), false);
});

test('canonical 布局 ownership 必须逐字段优先于 legacy', () => {
  const source = chart('priority-store', '区域销售额', 'bar', 2, 3, 10, 10);
  source.viewConfig.dashboardVisualOverrides = {
    layoutVariant: 'business',
    layoutSlot: 'store',
    layoutGeometryCustomized: true,
  };
  source.viewConfig.dashboardOverrides = {
    layoutVariant: 'commandScreen',
    layoutSlot: 'store',
    layoutGeometryCustomized: false,
  };

  const result = applyDashboardLayoutVariant({
    layoutMode: 'business',
    components: [source],
    canvasStyle: { grid: 10 },
  });
  const resolved = visible(result)[0];
  assert.deepEqual(
    [resolved.x, resolved.y, resolved.sizeX, resolved.sizeY],
    [0, 9, 48, 20],
    'canonical 明确声明非自定义时不得被 legacy true 覆盖',
  );
});

test('布局实体化必须恢复目标布局自己的几何并保留另一布局映射', () => {
  const source = chart('remembered-store', '店铺销售', 'bar', 50, 40, 12, 12);
  const layoutGeometries = {
    business: { x: 2, y: 3, sizeX: 40, sizeY: 18 },
    commandScreen: { x: 30, y: 2, sizeX: 34, sizeY: 14 },
  };
  source.viewConfig.dashboardVisualOverrides = {
    layoutVariant: 'business',
    layoutSlot: 'store',
    layoutGeometryCustomized: true,
    layoutGeometries,
  };
  source.viewConfig.dashboardOverrides = {
    layoutVariant: 'business',
    layoutSlot: 'store',
    layoutGeometryCustomized: true,
    layoutGeometries,
  };

  const business = visible(applyDashboardLayoutVariant({
    layoutMode: 'business', components: [source], canvasStyle: { grid: 10 },
  }))[0];
  const command = visible(applyDashboardLayoutVariant({
    layoutMode: 'commandScreen', components: [source], canvasStyle: { grid: 10 },
  }))[0];

  assert.deepEqual([business.x, business.y, business.sizeX, business.sizeY], [2, 3, 40, 18]);
  assert.deepEqual([command.x, command.y, command.sizeX, command.sizeY], [30, 2, 34, 14]);
  assert.deepEqual(command.viewConfig.dashboardOverrides.layoutGeometries, layoutGeometries);
});

test('未匹配槽位的组件恢复布局几何时必须同步像素尺寸', () => {
  const source = chart('generic-remembered', '会员转化分析', 'scatter', 4, 4, 24, 12);
  source.viewConfig.dashboardOverrides = {
    layoutGeometries: {
      commandScreen: { x: 7, y: 8, sizeX: 20, sizeY: 11 },
    },
  };
  const resolved = visible(applyDashboardLayoutVariant({
    layoutMode: 'commandScreen',
    components: [source],
    canvasStyle: { grid: 10 },
  }))[0];
  assert.deepEqual([resolved.x, resolved.y, resolved.sizeX, resolved.sizeY], [7, 8, 20, 11]);
  assert.deepEqual([resolved.style.width, resolved.style.height], [400, 220]);
});

test('业务布局不得把总花费组合图塞进指标卡槽或用目标仪表盘替代人员销售', () => {
  const actualBusinessOrder = [
    chart('metric-sales', '销售额', 'metricCard', 0, 0, 18, 8),
    chart('metric-spend', '总花费(不含短视频)', 'metricCard', 18, 0, 18, 8),
    chart('chart-spend', '主产品总花费', 'combo', 36, 0, 18, 8),
    chart('filter', '筛选器', 'filter', 72, 0, 24, 8),
    chart('store', '店铺销售', 'combo', 0, 9, 48, 20),
    chart('rank', '主产品销售额', 'horizontalBar', 48, 9, 24, 20),
    chart('staff', '人员销售', 'combo', 48, 9, 48, 20),
    chart('goal', '目标完成度', 'gaugeFull', 72, 9, 24, 20),
    chart('category', '品类销售', 'combo', 0, 30, 48, 20),
  ];

  const shown = visible(applyDashboardLayoutVariant({
    layoutMode: 'business',
    components: actualBusinessOrder,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
  }));
  const spendMetric = shown.find((item) => item.id === 'metric-spend');
  const spendChart = shown.find((item) => item.id === 'chart-spend');

  assert.deepEqual([spendMetric?.x, spendMetric?.y, spendMetric?.sizeX, spendMetric?.sizeY], [36, 0, 18, 8]);
  assert.deepEqual([spendChart?.x, spendChart?.y, spendChart?.sizeX, spendChart?.sizeY], [72, 30, 24, 20]);
  assertNoThemeRoleWrite(spendChart);
  assert.equal(shown.some((item) => item.id === 'staff'), true, '人员销售必须保留在人员图表槽');
  assert.equal(shown.some((item) => item.id === 'goal'), true, '目标完成度必须保留在独立仪表盘槽');
  assert.equal(
    shown.filter((item) => item.innerType === 'chart').every((item) => Number(item.sizeY) >= 20),
    true,
    '业务布局不得再产生高度仅 8 格的图表',
  );
});

test('布局切换必须把筛选器绑定重映射到当前布局中的同源图表', () => {
  const fixture = duplicatedTmallFixture.map((component) => {
    if (component.id !== 'command-filter') return component;
    return {
      ...component,
      filterConfig: {
        filterType: 'dateRange',
        field: '统计日期',
        linkageTargets: ['command-store', 'command-staff', 'command-category'],
        fieldMapping: {
          'command-store': '统计日期',
          'command-staff': '统计日期',
          'command-category': '统计日期',
        },
        targetMappings: [
          { componentId: 'command-store', field: '统计日期', sourceType: 'analysis', sourceId: '3', status: 'ok' },
          { componentId: 'command-staff', field: '统计日期', sourceType: 'analysis', sourceId: '3', status: 'ok' },
          { componentId: 'command-category', field: '统计日期', sourceType: 'analysis', sourceId: '3', status: 'ok' },
        ],
      },
    };
  });

  const result = materializeDashboardLayoutVariant({
    layoutMode: 'business',
    components: fixture,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
    pages: [{ id: 'page_1', name: '页面1', order: 1 }],
    currentPageId: 'page_1',
  });
  const filter = visible(result).find((component) => component.innerType === 'filter');
  const targetIds = new Set(filter?.filterConfig?.linkageTargets || []);

  for (const id of ['business-store', 'business-staff', 'business-category']) {
    assert.ok(targetIds.has(id), `业务布局筛选器必须绑定当前可见图表：${id}`);
    assert.equal(filter?.filterConfig?.fieldMapping?.[id], '统计日期');
  }
  assert.equal(targetIds.has('command-store'), false, '业务布局不能继续绑定已隐藏的大屏图表');
});

test('编辑端日期筛选必须覆盖同一分析表中未逐一配置资产映射的可见图表', () => {
  const fixture = duplicatedTmallFixture.map((component) => {
    if (component.id !== 'command-filter') return component;
    return {
      ...component,
      filterConfig: {
        filterType: 'dateRange',
        field: '统计日期',
        linkageTargets: ['command-store'],
        fieldMapping: { 'command-store': '统计日期' },
        targetMappings: [
          { componentId: 'command-store', field: '统计日期', sourceType: 'analysis', sourceId: '3', status: 'ok' },
        ],
      },
    };
  });

  const result = materializeDashboardLayoutVariant({
    layoutMode: 'business',
    components: fixture,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
    pages: [{ id: 'page_1', name: '页面1', order: 1 }],
    currentPageId: 'page_1',
  });
  const filter = visible(result).find((component) => component.innerType === 'filter');
  const targetIds = new Set(filter?.filterConfig?.linkageTargets || []);
  const visibleAnalysisChartIds = visible(result)
    .filter((component) => component.innerType === 'chart' || component.innerType === 'metricCard')
    .filter((component) => component.viewConfig?.analysisTableId === '3')
    .map((component) => component.id);

  assert.equal(visibleAnalysisChartIds.length, 9, '当前业务布局应保留九个可筛选的分析表图表');
  for (const id of visibleAnalysisChartIds) {
    assert.ok(targetIds.has(id), `同一分析表的当前业务布局图表必须响应日期筛选：${id}`);
    assert.equal(filter?.filterConfig?.fieldMapping?.[id], '统计日期');
  }
});

test('布局切换后必须自动落到包含可见组件的对应分页', () => {
  const pages = [
    { id: 'page_1', name: '页面1', order: 1 },
    { id: 'comp_1783858926796_azo4o7z', name: '页面2', order: 2 },
  ];
  const pagedFixture = duplicatedTmallFixture.map((component) => ({
    ...component,
    pageId: component.id.startsWith('business-') ? pages[1].id : pages[0].id,
  }));

  const business = applyDashboardLayoutVariant({
    layoutMode: 'business',
    components: pagedFixture,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
  });
  const command = applyDashboardLayoutVariant({
    layoutMode: 'commandScreen',
    components: pagedFixture,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
  });

  assert.equal(
    selectDashboardLayoutPageId({
      layoutMode: 'business',
      components: business.components,
      pages,
      currentPageId: 'page_1',
    }),
    pages[1].id,
  );
  assert.equal(
    selectDashboardLayoutPageId({
      layoutMode: 'commandScreen',
      components: command.components,
      pages,
      currentPageId: pages[1].id,
    }),
    pages[0].id,
  );
});

test('业务布局不能切到没有可见组件的业务分页', () => {
  const pages = [
    { id: 'page_1', name: '页面1', order: 1 },
    { id: 'page_2', name: '页面2', order: 2 },
  ];
  const pageOneFixture = duplicatedTmallFixture.map((component) => ({
    ...component,
    pageId: pages[0].id,
  }));
  const business = applyDashboardLayoutVariant({
    layoutMode: 'business',
    components: pageOneFixture,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
  });

  assert.equal(
    selectDashboardLayoutPageId({
      layoutMode: 'business',
      components: business.components,
      pages,
      currentPageId: pages[0].id,
    }),
    pages[0].id,
    '业务布局切换后必须落到实际有可见组件的分页，不能只因页面名像业务页就切到空页',
  );
});

test('布局槽位竞争不能跨分页隐藏另一页的已发布组件', () => {
  const pages = [
    { id: 'page_1', name: '页面1', order: 1 },
    { id: 'comp_1783858926796_azo4o7z', name: '页面2', order: 2 },
  ];
  const pagedFixture = duplicatedTmallFixture.map((component) => ({
    ...component,
    pageId: component.id.startsWith('business-') ? pages[1].id : pages[0].id,
  }));

  const business = materializeDashboardLayoutVariant({
    layoutMode: 'business',
    components: pagedFixture,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
    pages,
    currentPageId: pages[1].id,
  });
  const shown = visible(business);
  const pageOneShown = shown.filter((component) => component.pageId === pages[0].id);
  const pageTwoShown = shown.filter((component) => component.pageId === pages[1].id);

  assert.ok(pageOneShown.length > 0, '页面1已有发布组件时不能被页面2业务布局槽位清空');
  assert.ok(pageTwoShown.length > 0, '页面2业务布局组件仍应保留');
  assert.ok(pageTwoShown.some((component) => component.id === 'business-store'));
});

test('布局模式组件分散在多个分页时不得为了当前页重写发布分页', () => {
  const pages = [
    { id: 'page_1', name: '页面1', order: 1 },
    { id: 'page_2', name: '页面2', order: 2 },
  ];
  const splitFixture = duplicatedTmallFixture.map((component, index) => ({
    ...component,
    pageId: component.id.startsWith('business-')
      ? (index % 2 === 0 ? pages[0].id : pages[1].id)
      : pages[0].id,
  }));

  const business = materializeDashboardLayoutVariant({
    layoutMode: 'business',
    components: splitFixture,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
    pages,
    currentPageId: pages[0].id,
  });
  const shown = visible(business);
  const currentPageShown = shown.filter((component) => component.pageId === business.pageId);
  const visiblePageIds = new Set(shown.map((component) => component.pageId));

  assert.equal(shown.length, 10);
  assert.ok(currentPageShown.length > 0, '建议落点必须仍是有内容的分页');
  assert.ok(visiblePageIds.size > 1, '布局实体化不得把已发布分页强行合并成单页');
  assert.equal(
    splitFixture.find((component) => component.id === 'command-store')?.pageId,
    pages[0].id,
    '未选中的对端布局组件不能被布局切换顺手改页',
  );
});

test('布局切换必须清理旧白底视觉覆盖，让图表和画布吃同一主题', () => {
  const business = materializeDashboardLayoutVariant({
    layoutMode: 'business',
    components: duplicatedTmallFixture,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
    pages: [{ id: 'page_1', name: '页面1', order: 1 }],
    currentPageId: 'page_1',
  });

  for (const component of visible(business)) {
    assert.equal(component.style?.backgroundColor, 'transparent', `${component.id} 组件外壳不能保留旧白底`);
    assert.equal(component.style?.borderColor, 'transparent', `${component.id} 组件外壳不能保留旧白色边框`);
    assert.equal(component.style?.boxShadow, 'none', `${component.id} 组件外壳不能保留旧卡片投影`);
    assert.equal(component.commonBackground?.backgroundColor, 'transparent', `${component.id} 公共背景不能保留旧白底`);
    assert.equal(component.viewConfig?.dashboardVisualOverrides?.component, undefined, `${component.id} 必须删除旧 component 白底覆盖`);
    assert.equal(component.viewConfig?.dashboardOverrides?.component, undefined, `${component.id} 必须删除旧 dashboardOverrides.component 白底覆盖`);
    assert.equal(component.viewConfig?.dashboardOverrides?.visual?.component, undefined, `${component.id} 必须删除旧 visual.component 白底覆盖`);
  }
});

test('布局槽位图表必须启用完整数据标签', () => {
  const hiddenLabels = duplicatedTmallFixture.map((component) => {
    if (component.id !== 'command-store' && component.id !== 'command-rank') return component;
    return {
      ...component,
      viewConfig: {
        ...component.viewConfig,
        showLabel: false,
        yFields: [{ field: 'sales' }],
        barMeasures: [{ field: 'sales' }],
        lineMeasures: [{ field: 'rate' }],
        dashboardOverrides: {
          ...(component.viewConfig.dashboardOverrides || {}),
          visual: {
            ...((component.viewConfig.dashboardOverrides || {}).visual || {}),
            showLabel: false,
            label: { visible: false },
          },
        },
      },
    };
  });

  const command = materializeDashboardLayoutVariant({
    layoutMode: 'commandScreen',
    components: hiddenLabels,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
    pages: [{ id: 'page_1', name: '页面1', order: 1 }],
    currentPageId: 'page_1',
  });

  const storeChart = visible(command).find((item) => item.id === 'command-store');
  const rankChart = visible(command).find((item) => item.id === 'command-rank');

  assert.equal(storeChart?.viewConfig?.showLabel, false, '布局切换不得覆盖组合图显式关闭的数据标签');
  assert.equal(storeChart?.viewConfig?.dashboardOverrides?.visual?.showLabel, false, '布局视觉覆盖必须保持显式关闭');
  assert.equal(storeChart?.viewConfig?.dashboardOverrides?.visual?.label?.visible, false, '嵌套标签可见性必须保持显式关闭');
  assert.equal(rankChart?.viewConfig?.showLabel, false, '布局切换不得覆盖横向排行图显式关闭的数据标签');
});

test('业务布局必须隐藏已由槽位胜出者覆盖的同类竞争组件，避免重复指标残留', () => {
  const withDuplicateSpendMetric = [
    ...duplicatedTmallFixture,
    chart('business-spend-no-short-video', '总花费(不含短视频)', 'metricCard', 0, 40, 18, 10),
  ];

  const business = materializeDashboardLayoutVariant({
    layoutMode: 'business',
    components: withDuplicateSpendMetric,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
    pages: [{ id: 'page_1', name: '页面1', order: 1 }],
    currentPageId: 'page_1',
  });

  const shownTitles = visible(business).map((item) => item.viewConfig?.title);
  assert.equal(visible(business).length, 10, '业务布局应只保留原型槽位图表，重复竞争指标不能残留在画布上');
  assert.ok(shownTitles.includes('总花费(含短视频)'));
  assert.equal(shownTitles.includes('总花费(不含短视频)'), false);
});

test('业务布局不能隐藏未命中模板关键词的真实图表', () => {
  const genericFixture = [
    chart('generic-a', '线上投放复盘', 'scatter', 4, 4, 24, 12),
    chart('generic-b', '会员转化分析', 'pie', 32, 4, 24, 12),
    chart('generic-c', '渠道 ROI 分布', 'funnel', 60, 4, 24, 12),
  ];
  const result = applyDashboardLayoutVariant({
    layoutMode: 'business',
    components: genericFixture,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
  });

  const shown = visible(result);
  assert.equal(shown.length, genericFixture.length, '未匹配业务模板 slot 的图表也必须保留显示，不能造成切换后缺图');
  assert.deepEqual(new Set(shown.map((item) => item.viewConfig?.title)), new Set(['线上投放复盘', '会员转化分析', '渠道 ROI 分布']));
});

test('保留的未匹配真实图表必须保留显式标签开关', () => {
  const genericFixture = [
    chart('generic-a', '线上投放复盘', 'scatter', 4, 4, 24, 12),
    chart('generic-b', '会员转化分析', 'pie', 32, 4, 24, 12),
  ].map((component) => ({
    ...component,
    viewConfig: {
      ...component.viewConfig,
      showLabel: false,
      yFields: [{ field: 'sales' }],
    },
  }));

  const business = materializeDashboardLayoutVariant({
    layoutMode: 'business',
    components: genericFixture,
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
    pages: [{ id: 'page_1', name: '页面1', order: 1 }],
    currentPageId: 'page_1',
  });

  for (const component of visible(business)) {
    assert.equal(component.viewConfig?.showLabel, false, `${component.id} 保留图表不得覆盖显式关闭`);
  }
});

test('旧组件只声明 componentType 为 chart 时也必须保留显式标签开关', () => {
  const legacyComponentTypeOnly = {
    ...chart('legacy-chart', '店铺销售', 'combo', 28, 0, 38, 16),
    innerType: undefined,
    componentType: 'chart',
    viewConfig: {
      ...chart('legacy-chart', '店铺销售', 'combo', 28, 0, 38, 16).viewConfig,
      showLabel: false,
      barMeasures: [{ field: 'sales' }],
      lineMeasures: [{ field: 'rate' }],
    },
  };

  const command = materializeDashboardLayoutVariant({
    layoutMode: 'commandScreen',
    components: [legacyComponentTypeOnly],
    canvasStyle: { width: 1920, height: 1080, grid: 10 },
    pages: [{ id: 'page_1', name: '页面1', order: 1 }],
    currentPageId: 'page_1',
  });

  const legacy = visible(command).find((item) => item.id === 'legacy-chart');
  assert.equal(legacy?.viewConfig?.showLabel, false, '旧 componentType 图表不得覆盖显式关闭');
});
