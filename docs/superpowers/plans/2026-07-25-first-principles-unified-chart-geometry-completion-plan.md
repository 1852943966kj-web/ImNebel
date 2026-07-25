# 第一性原理统一图表几何收口 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 以数据完整、有限像素可行、实际渲染事实可信和三端同输入同结果为出发点，替换横向条形图的渲染前几何推算，完成图表标签、容量、滑动、缩放、双轴、透明业务表面及持久化的全部遗留事项，并用真实页面证据和独立六维审查收口后合入 GitHub `main`。

**Architecture:** `resolveChartGeometry()` 继续作为共享编排入口，但不追求“只有一个函数”；容量、柱组、导航、实测标签和对比度由职责单一的纯求解器消费同一规范化 contract。`RuntimeChartRenderer.vue` 只管理共享 ECharts 实例、容器尺寸、dataZoom 状态和测量时序；`chartRenderedMeasurement.ts` 只采集 raw index、实际矩形、文字尺寸及已合成背景像素；`HorizontalBarLabelLayer.vue` 只执行最终决策。看板编辑、分析表编辑和门户用户端继续共用这一运行时，不增加端侧阈值或补丁。

**Tech Stack:** TypeScript、Vue 3、ECharts 6、vue-echarts、zrender、ResizeObserver、Node.js `node:test`/`assert`、esbuild、Playwright、PowerShell 7、npm workspaces、GitHub CLI。

---

## 0. 已完成基线与本计划边界

下列结果已完成，实施时保留并只做防回归验证：

- `e34df9e5` 已解除数据标签对 tooltip 深色背景的错误继承，常态标签背景透明。
- `e70bd8bc` 已记录并批准两阶段、实际测量驱动的设计规格。
- Phase B Task 5 已通过独立六维复验：图例不再放在左右侧；主题角色不再作为新配置入口。
- 统一宋体、柱组间距属性、类目 navigator 和共享 `RuntimeChartRenderer` 已有基础实现，但仍需用真实像素和三端回归证明。

下列事项尚未完成，全部纳入本计划：

- 用后续提交替换 `4aed6cd5` 的渲染前横条标签几何，不执行 `reset`、`checkout` 或历史改写。
- 修复半透明/渐变/低 `colorOpacity` 的实际对比度、dataZoom 尾窗 raw index、safe rail 和极端尺寸同步滚动。
- 修复或证明类目间距、组内间距真实生效；宽组件不能仍只显示两个类目。
- 21/163 类目保持完整源数据；柱状图使用横向 slider，条形图使用纵向 slider，容器能直接容纳时不显示多余 navigator。
- 修复右侧双 Y 轴标签与折线、坐标轴和 dataZoom 的遮挡。
- 指标卡和筛选器业务表面透明，文字仍满足可读对比度。
- 三端共享最终 geometry signature；resize 不重建图表根，dataZoom 保持用户窗口锚点。
- 看板八方向拖拽缩放有实时尺寸、最小尺寸、父容器边界、保存和刷新恢复证据。
- `readingPolicy`、`labelDensity`、`7/21` 计数、主题角色控件和左右侧图例不得回归。
- 三端真实页面、SVG/Canvas 像素证据、全量 test/build/lint、独立六维审查、GitHub PR 与 `main` 合并尚未完成。

## 1. 文件职责

### 新建

- `apps/shared/chartRenderedMeasurement.ts`：从 ECharts/zrender/Canvas 采集事实型 `ChartRenderedMeasurement`，不做 placement、颜色或容量决策。
- `apps/shared/horizontalBarLabelGeometry.ts`：根据实测 mark、文字和背景样本求解 outside-end、inside-end、safe-rail、颜色和滚动。
- `apps/shared/components/HorizontalBarLabelLayer.vue`：按最终决策绘制共享横条标签并与图形内容同步滚动。
- `tools/chartRenderedMeasurement.test.mjs`：测量适配器的 raw index、变换矩形、像素采样和失败降级测试。
- `tools/horizontalBarRenderedGeometry.test.mjs`：最终标签、对比度、safe rail、单向收敛和尾窗身份的纯合同测试。
- `tools/chartGeometryOwnership.test.mjs`：Renderer、标签层、三端和测量层的职责边界测试。
- `tools/chartThreeSurfaceGeometry.test.mjs`：看板、分析表和门户对相同 fixture 的最终 signature 一致性测试。
- `tools/chartGeometryRealPageQa.mjs`：三端真实页面的交互、SVG/Canvas 像素和证据清单采集器。
- `artifacts/chart-geometry-final/visual-evidence.json`：最终 QA 结构化证据；截图由 QA 脚本写入同目录。

### 修改

- `apps/shared/chartGeometry.ts`：扩展共享输入/输出、两阶段 session、最终标签决策和稳定 signature。
- `apps/shared/cartesianLabelLayout.ts`：删除 `4aed6cd5` 增加的横向柱体预估 contract；保留非横向布局的现有职责。
- `apps/shared/chartConfig.ts`：横向 auto 标签关闭 ECharts native label，只消费初始共享几何；保留 tooltip 背景。
- `apps/shared/chartRuntimeOption.ts`：向共享运行时传递规范化 spec、主题、容器和稳定系列 id，不复制几何公式。
- `apps/shared/components/RuntimeChartRenderer.vue`：执行 initial → render → measure → final 的有界流程，保存 navigator/session，并挂载共享标签层。
- `apps/shared/chartViewport.ts`：只在测量证明有需要时修正双 Y 轴、plot 和 navigator 的共享空间合同。
- `apps/shared/categoryNavigator.ts`：保持完整源数组，以 raw index 保存和恢复首/中/尾窗口。
- `apps/shared/dashboardThemeRuntime.ts`、`apps/shared/dashboardComponentSemantics.ts`：统一透明业务表面与文字 token，不写端侧 CSS 特例。
- `apps/admin/src/editor-components/chart/Attr.vue`：保留真实有效的类目/组内间距入口，不恢复退役属性。
- `apps/admin/src/editor-components/chart/Component.vue`：只向共享 Renderer 传业务输入。
- `apps/admin/src/editor-components/canvas/EditorComponent.vue`：复用现有八方向 handle、逐帧预览和最小 100px 求解，不建立新的拖拽实现。
- `apps/admin/src/views/analysis/AnalysisTableEditorView.vue`：只向共享 Renderer 传分析预览输入；移除画布两侧占空间的图表类型标签（不影响配置面板中的图表类型选择）。
- `apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue`：复用现有八方向缩放和共享表面 token，完成尺寸保存合同。
- `apps/admin/src/views/dashboard-center/DashboardEditorView.vue`：沿用 `transform-start/updatePosition/transform-end` 事务，将一次拖拽归并为一次历史提交。
- `apps/admin/src/stores/dashboardEditor.ts`：在已有组件事务中持久化规范化 `sizeX/sizeY`。
- `apps/portal/src/views/portal/PortalDashboardView.vue`：只消费发布后的共享尺寸、主题和 Renderer；筛选器外层透明。
- `tools/horizontalBarLabelBackground.test.mjs`：把原预估几何断言迁移为实际渲染事实断言，并继续作为默认门禁。
- `tools/chartGeometry.test.mjs`、`tools/chartConfig.test.mjs`、`tools/chartViewportRightLabelPolicy.test.mjs`：扩充容量、间距、双轴和防回归合同。
- `tools/runtimeChartTextVisibility.test.mjs`、`tools/dashboardVueResizeIntegration.test.mjs`、`tools/dashboardComponentResize.test.mjs`、`tools/dashboardNonEChartsTokens.test.mjs`：扩充运行时、拖拽持久化和透明表面证据。
- `package.json`：把新合同和真实渲染门禁接入 `test:chart-geometry`，保持串行执行。

## 2. 串行执行与独立审查协议

- 开发、测试和审查全部串行；同一时刻最多运行一个实现线程或一个审查线程。
- 遇到 `429 Too Many Requests` 立即停止该次调用，不自动重试；保留当前工作树和测试输出，下一次用户继续时从最后一个已验证步骤恢复。
- 每个 Task 先产生可信 RED，再写最小实现，GREEN 后只提交该 Task 的文件。
- 每个 Phase 完成后启动一个全新独立审查线程；审查者只读，不修改代码，从需求完整性、逻辑正确性、边界情况、代码质量、测试覆盖、实际运行结果六维给出证据和问题清单。
- 主线程逐项修复 Critical、Important、Minor，重跑受影响门禁，然后把证据交回同一个审查线程复验；问题未清零就继续循环。
- 所有 `git add` 都列出精确文件，禁止 `git add .`；不处理工作树中与本计划无关的用户文件。

统一审查提示词固定为：

```text
你是本阶段独立严格审查者，只读检查，禁止修改任何文件。请从需求完整性、逻辑正确性、边界情况、代码质量、测试覆盖、实际运行结果六个方面审查本阶段 diff 和证据。逐项列出 Critical/Important/Minor，给出绝对文件路径、行号、复现命令和可验证的失败依据；若某一维没有问题，也必须列出你检查过的证据。只有六维均有证据且问题清单为空时才批准。不要因为测试通过而推定真实页面正确。
```

## Phase A：建立事实测量和最终共享决策

### Task 1：先锁定职责边界与两阶段合同

**Files:**
- Create: `tools/chartGeometryOwnership.test.mjs`
- Modify: `tools/chartGeometry.test.mjs`
- Modify: `package.json`

- [ ] **Step 1：写失败的所有权测试。** 新测试读取生产源码并固定边界：三端只能导入 `RuntimeChartRenderer`；测量对象不得包含 `placement/mode/readableColor/scroll`；标签层不得导入 ChartSpec、主题或求解器；Renderer 不得出现 `4.5`、`safeRailWidth`、`minimumCategorySpan` 等策略常量。

```js
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(path, 'utf8');
const [renderer, measurement, layer, dashboard, analysis, portal] = await Promise.all([
  read('apps/shared/components/RuntimeChartRenderer.vue'),
  read('apps/shared/chartRenderedMeasurement.ts'),
  read('apps/shared/components/HorizontalBarLabelLayer.vue'),
  read('apps/admin/src/editor-components/chart/Component.vue'),
  read('apps/admin/src/views/analysis/AnalysisTableEditorView.vue'),
  read('apps/portal/src/views/portal/PortalDashboardView.vue'),
]);

for (const [name, source] of [['dashboard', dashboard], ['analysis', analysis], ['portal', portal]]) {
  assert.match(source, /RuntimeChartRenderer/, `${name} must use the shared renderer`);
  assert.doesNotMatch(source, /from ['"][^'"]*(chartGeometry|chartViewport|categoryNavigator|chartRenderedMeasurement|horizontalBarLabelGeometry)/);
}
assert.doesNotMatch(measurement, /placement|readableColor|safe-rail|scrollX|scrollY/);
assert.doesNotMatch(layer, /ChartSpec|resolveChartGeometry|contrast|luminance|getModel/);
assert.doesNotMatch(renderer, /4\.5|safeRailWidth|minimumCategorySpan|readableLabelColor/);
```

- [ ] **Step 2：运行测试并确认 RED。**

Run: `pwsh -NoProfile -Command 'node tools/chartGeometryOwnership.test.mjs'`

Expected: FAIL，首先因 `apps/shared/chartRenderedMeasurement.ts` 或 `HorizontalBarLabelLayer.vue` 不存在；不得通过放宽正则把测试变绿。

- [ ] **Step 3：在 `chartGeometry.test.mjs` 写两阶段类型/行为 RED。** fixture 必须断言初始阶段请求测量、最终阶段 signature 稳定、同 generation 最多一次 rail 重测。

```js
const initial = geometry.resolveChartGeometry(fixture({ rendered: undefined }));
assert.equal(initial.phase, 'initial');
assert.equal(initial.requiresRemeasure, true);

const final = geometry.resolveChartGeometry(fixture({ rendered: measuredFixture }));
assert.equal(final.phase, 'final');
assert.equal(final.signature, geometry.resolveChartGeometry(fixture({ rendered: measuredFixture })).signature);
assert.equal(final.labels.items.every((item) => Number.isInteger(item.rawIndex)), true);
```

- [ ] **Step 4：把新门禁加入根脚本并确认仍为 RED。**

```json
"test:chart-geometry": "node tools/chartGeometryOwnership.test.mjs && node tools/chartGeometry.test.mjs && node tools/chartRenderedMeasurement.test.mjs && node tools/horizontalBarRenderedGeometry.test.mjs && node tools/chartViewport.test.mjs && node tools/chartViewportRightLabelPolicy.test.mjs && node tools/chartConfig.test.mjs && node tools/horizontalBarLabelBackground.test.mjs"
```

Run: `pwsh -NoProfile -Command 'npm run test:chart-geometry'`

Expected: FAIL 于新的两阶段合同，既有测试在此前保持通过。

- [ ] **Step 5：本 Task 不提交。** RED 测试与 Task 2、Task 3 的最小实现一起提交，避免主分支出现只引用不存在文件的门禁。

### Task 2：实现事实型 ECharts 测量适配器

**Files:**
- Create: `apps/shared/chartRenderedMeasurement.ts`
- Create: `tools/chartRenderedMeasurement.test.mjs`

- [ ] **Step 1：写 raw index、实际矩形和失败降级 RED。** 使用可控 ECharts stub 证明 render index `0` 可映射为 raw index `150`，矩形应用最终 transform，采样失败返回 `unknown` 而不是猜黑白色。

```js
const measured = measurement.collectChartRenderedMeasurement({
  chart: tailWindowChartStub,
  generation: 'g-tail',
  labelRequests: [{ seriesId: 'sales', renderIndex: 0, text: '尾窗值', fontSize: 12, fontFamily: 'SimSun' }],
});
assert.equal(measured.marks[0].rawIndex, 150);
assert.deepEqual(measured.marks[0].barRect, { x: 24, y: 18, width: 96, height: 12 });
assert.equal(measured.marks[0].barHostSamples.length > 0, true);
assert.equal(measured.surfaceHostSamples[0].status, 'unknown');
```

- [ ] **Step 2：运行测试并确认 RED。**

Run: `pwsh -NoProfile -Command 'node tools/chartRenderedMeasurement.test.mjs'`

Expected: FAIL with `collectChartRenderedMeasurement is not a function`。

- [ ] **Step 3：定义完整事实合同。** 该文件只能导出事实类型、文字测量、像素采样和 `collectChartRenderedMeasurement()`；不能输出 inside/outside/safe 策略。

```ts
export type Rect = { x: number; y: number; width: number; height: number };
export type RgbaSample =
  | { status: 'sampled'; r: number; g: number; b: number; a: number }
  | { status: 'unknown' };

export type ChartRenderedMeasurement = {
  generation: string;
  plotRect: Rect;
  visibleWindow: { startRawIndex: number; endRawIndex: number };
  marks: Array<{
    seriesId: string;
    rawIndex: number;
    categoryIndex: number;
    barRect: Rect;
    barHostSamples: RgbaSample[];
  }>;
  labels: Array<{
    seriesId: string;
    rawIndex: number;
    text: string;
    fontFamily: string;
    fontSize: number;
    measuredWidth: number;
    measuredHeight: number;
  }>;
  surfaceHostSamples: RgbaSample[];
};
```

- [ ] **Step 4：实现最小事实采集。** 使用 `seriesModel.getData().getRawIndex(renderIndex)` 获取身份；使用 zrender 元素的 `getBoundingRect().clone().applyTransform(el.transform)` 获取最终矩形；Canvas `getImageData` 失败时写入 `{ status: 'unknown' }`。对 null/NaN/不可见 mark 不伪造矩形。

```ts
const rawIndex = data.getRawIndex(renderIndex);
const rect = graphicEl.getBoundingRect().clone();
if (graphicEl.transform) rect.applyTransform(graphicEl.transform);
marks.push({
  seriesId,
  rawIndex,
  categoryIndex: rawIndex,
  barRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
  barHostSamples: sampleRect(canvasContext, rect),
});
```

- [ ] **Step 5：运行聚焦测试。**

Run: `pwsh -NoProfile -Command 'node tools/chartRenderedMeasurement.test.mjs'`

Expected: PASS；输出覆盖尾窗 raw index、transform 后矩形、透明像素、Canvas 安全异常和单 mark 缺失。

- [ ] **Step 6：提交事实采集。**

```powershell
git add apps/shared/chartRenderedMeasurement.ts tools/chartRenderedMeasurement.test.mjs tools/chartGeometryOwnership.test.mjs tools/chartGeometry.test.mjs package.json
git commit -m "test: define rendered chart measurement contract"
```

### Task 3：让共享决策链消费实测事实

**Files:**
- Create: `apps/shared/horizontalBarLabelGeometry.ts`
- Create: `tools/horizontalBarRenderedGeometry.test.mjs`
- Modify: `apps/shared/chartGeometry.ts`
- Modify: `apps/shared/cartesianLabelLayout.ts`
- Modify: `tools/chartGeometry.test.mjs`

- [ ] **Step 1：写最终 placement 与对比度 RED。** 覆盖不透明、rgba、渐变采样、`colorOpacity=0.1/0.5/1`、正负值、零、null、NaN、长文字、多系列和 `100x100`。

```js
const decision = labels.resolveHorizontalBarRenderedLabels({
  plotRect: { x: 20, y: 8, width: 120, height: 80 },
  marks: [{ seriesId: 's1', rawIndex: 150, categoryIndex: 150, barRect: { x: 20, y: 20, width: 18, height: 10 }, barHostSamples: mixedSamples }],
  labels: [{ seriesId: 's1', rawIndex: 150, text: '123456789', fontFamily: 'SimSun', fontSize: 11, measuredWidth: 66, measuredHeight: 12 }],
  surfaceHostSamples: lightSamples,
  themeTextCandidates: ['#1f2329', '#ffffff', '#000000'],
});
assert.equal(decision.items[0].key, 's1:150');
assert.equal(decision.items[0].placement, 'safe-rail');
assert.equal(decision.rail.scrollX, true);
assert.ok(decision.items[0].minimumContrast >= 4.5);
```

- [ ] **Step 2：运行测试并确认 RED。**

Run: `pwsh -NoProfile -Command 'node tools/horizontalBarRenderedGeometry.test.mjs'`

Expected: FAIL with `resolveHorizontalBarRenderedLabels is not a function`。

- [ ] **Step 3：实现纯标签求解器。** 严格按顺序尝试完整条外空间、完整条内空间、safe rail；bbox 任一点低于 4.5:1 就不能留在该 host。unknown 样本直接进入 rail。字号不得低于 `MINIMUM_CHART_FONT_SIZE`。

```ts
export type HorizontalBarLabelDecision = {
  items: Array<{
    key: string;
    seriesId: string;
    rawIndex: number;
    text: string;
    placement: 'outside-end' | 'inside-end' | 'safe-rail';
    rect: Rect;
    color: string;
    minimumContrast: number;
  }>;
  rail: {
    visible: boolean;
    rect: Rect;
    scrollX: boolean;
    scrollY: boolean;
    contentWidth: number;
    contentHeight: number;
  };
};

export function resolveHorizontalBarRenderedLabels(input: HorizontalBarRenderedLabelInput): HorizontalBarLabelDecision {
  const occupied: Rect[] = input.marks.map((mark) => mark.barRect);
  const items = input.labels.map((label) => resolveOneLabel(label, input, occupied));
  return resolveRail(items, input.plotRect, input.minimumFontSize);
}
```

- [ ] **Step 4：扩展 `resolveChartGeometry()` 两阶段 contract。** 输入加入稳定 series、theme、axes、interaction、`rendered` 和 opaque `session`；输出加入 `signature/phase/plot/labels/requiresRemeasure/session`。signature 只由规范化业务输入和实测事实决定，不含调用端名称、对象地址或时间。

```ts
export type ChartGeometryDecision = ChartGeometry & {
  signature: string;
  phase: 'initial' | 'final';
  plot: Rect;
  labels: HorizontalBarLabelDecision;
  requiresRemeasure: boolean;
  session: ChartGeometrySessionState;
};

export function resolveChartGeometry(input: ResolveChartGeometryInput): ChartGeometryDecision {
  const normalized = normalizeInput(input);
  const base = resolveInitialGeometry(normalized);
  const labels = input.rendered
    ? resolveHorizontalBarRenderedLabels(toRenderedLabelInput(normalized, input.rendered, base))
    : emptyLabelDecision(base.plot);
  return finalizeDecision(normalized, base, labels, input.session);
}
```

- [ ] **Step 5：删除被证据否定的横条预估 contract。** 从 `cartesianLabelLayout.ts` 删除 `createHorizontalBarDatumPlacementContract`、host 背景猜测及其只服务于预估矩形的类型；非横向 `createCartesianLabelLayoutSolver` 保持现有行为。

```ts
// cartesianLabelLayout.ts 最终只保留非实测图表仍需要的通用 labelLayout：
export function createCartesianLabelLayoutSolver(input: CartesianLabelSolverInput) {
  return (params: CartesianLabelLayoutParams): CartesianLabelLayoutResult => resolveCartesianLabel(params, input);
}
```

- [ ] **Step 6：验证纯决策和旧几何回归。**

Run: `pwsh -NoProfile -Command 'node tools/horizontalBarRenderedGeometry.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/chartGeometry.test.mjs'`

Expected: PASS；同一 generation rail 只可由关变开，第二次实测必须收敛；首/中/尾窗 key 均为 `seriesId:rawIndex`。

- [ ] **Step 7：提交共享最终决策。**

```powershell
git add apps/shared/horizontalBarLabelGeometry.ts apps/shared/chartGeometry.ts apps/shared/cartesianLabelLayout.ts tools/horizontalBarRenderedGeometry.test.mjs tools/chartGeometry.test.mjs
git commit -m "feat: resolve horizontal labels from rendered geometry"
```

### Phase A 独立严格审查

- [ ] **Step 1：串行启动一个全新只读审查线程。** 提供已批准规格、Task 1-3 diff、聚焦测试完整输出和 `git status --short`；使用本计划第 2 节固定提示词。
- [ ] **Step 2：审查者必须额外复算三个原阻断 fixture。** 正式 rgba 主题最低对比度、`100x100` 五系列长标签、dataZoom 尾窗 raw index；不得只读源码。
- [ ] **Step 3：主线程按清单逐项先补 RED 再修复。** 每次只运行对应聚焦命令，不并发启动其他线程。
- [ ] **Step 4：交回同一审查线程复验。** Critical/Important/Minor 全部为 0 且六维均引用证据后，才进入 Phase B。

## Phase B：接入共享运行时并闭环全部视觉遗留

### Task 4：实现共享标签层和有界两阶段运行时

**Files:**
- Create: `apps/shared/components/HorizontalBarLabelLayer.vue`
- Modify: `apps/shared/components/RuntimeChartRenderer.vue`
- Modify: `apps/shared/chartRuntimeOption.ts`
- Modify: `apps/shared/chartConfig.ts`
- Modify: `tools/horizontalBarLabelBackground.test.mjs`
- Modify: `tools/runtimeChartTextVisibility.test.mjs`

- [ ] **Step 1：把黑块/重影测试改为真实运行 RED。** 断言横向 auto 标签的 native `series.label.show === false`，页面只有一个视觉 label 节点；标签 `background-color: transparent`、`text-shadow: none`、`-webkit-text-stroke-width: 0`。

```js
assert.equal(option.series.every((series) => series.label?.show === false), true);
assert.equal(await page.locator('[data-horizontal-bar-label="sales:150"]').count(), 1);
const style = await page.locator('[data-horizontal-bar-label="sales:150"]').evaluate((el) => getComputedStyle(el));
assert.equal(style.backgroundColor, 'rgba(0, 0, 0, 0)');
assert.equal(style.textShadow, 'none');
assert.equal(style.webkitTextStrokeWidth, '0px');
```

- [ ] **Step 2：运行聚焦测试并确认 RED。**

Run: `pwsh -NoProfile -Command 'node tools/horizontalBarLabelBackground.test.mjs'`

Expected: FAIL，因为共享标签层尚未挂载或 native label 仍在绘制。

- [ ] **Step 3：实现只执行决策的标签层。** 标签层 props 只能是 `decision`；普通区 `pointer-events:none`，rail 仅在需要滚动时开启交互；标签和图形共享 `contentOffsetX/Y`。

```vue
<template>
  <div class="horizontal-bar-label-layer" aria-hidden="true">
    <div
      v-for="item in decision.items"
      :key="item.key"
      class="horizontal-bar-label"
      :data-horizontal-bar-label="item.key"
      :style="labelStyle(item)"
    >{{ item.text }}</div>
  </div>
</template>

<script setup lang="ts">
import type { HorizontalBarLabelDecision } from '../horizontalBarLabelGeometry';
const props = defineProps<{ decision: HorizontalBarLabelDecision }>();
const labelStyle = (item: HorizontalBarLabelDecision['items'][number]) => ({
  left: `${item.rect.x}px`, top: `${item.rect.y}px`, width: `${item.rect.width}px`,
  height: `${item.rect.height}px`, color: item.color,
});
</script>
```

- [ ] **Step 4：在 Renderer 中实现有界流程。** 每次数据/主题/resize 生成新 generation；初始 option 渲染后等待 ECharts `finished`，采集一次；仅当共享结果 `requiresRemeasure` 时重建 option 并再采集一次。Renderer 不自行判断 placement、对比度、rail 尺寸或容量。

```ts
async function finalizeRenderedGeometry(generation: string) {
  const chart = chartRef.value?.chart;
  if (!chart || generation !== activeGeneration.value) return;
  const measured = collectChartRenderedMeasurement({ chart, generation, labelRequests: runtimeLabelRequests.value });
  const decision = resolveChartGeometry({ ...geometryInput.value, rendered: measured, session: geometrySession.value });
  if (generation !== activeGeneration.value) return;
  geometrySession.value = decision.session;
  finalGeometry.value = decision;
  if (decision.requiresRemeasure && measuredPass.value === 0) {
    measuredPass.value = 1;
    chartOption.value = buildOptionForDecision(decision);
  }
}
```

- [ ] **Step 5：关闭横向 auto native label，保留 tooltip。** `chartConfig.ts` 不再调用预估横条 contract；tooltip 继续使用 `renderTokens.tooltip.background`，数据标签不设置 `backgroundColor`。

```ts
const usesSharedHorizontalLabels = isHorizontal && dataLabelVisible && labelPosition === 'auto';
label: {
  show: usesSharedHorizontalLabels ? false : dataLabelVisible,
  color: renderTokens?.text.primary,
  textBorderWidth: 0,
  textShadowBlur: 0,
}
```

- [ ] **Step 6：验证一次根、一次标签和有界重测。**

Run: `pwsh -NoProfile -Command 'node tools/horizontalBarLabelBackground.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/runtimeChartTextVisibility.test.mjs'`

Expected: PASS；每次 resize 只有一个 ECharts 根和一个共享 label；黑块、重影、越界为 0；单 generation 测量次数不超过 2。

- [ ] **Step 7：提交运行时接入。**

```powershell
git add apps/shared/components/HorizontalBarLabelLayer.vue apps/shared/components/RuntimeChartRenderer.vue apps/shared/chartRuntimeOption.ts apps/shared/chartConfig.ts tools/horizontalBarLabelBackground.test.mjs tools/runtimeChartTextVisibility.test.mjs
git commit -m "feat: render measured horizontal bar labels"
```

### Task 5：证明间距、容量、163 类目和双 Y 轴使用同一空间事实

**Files:**
- Modify: `apps/shared/chartGeometry.ts`
- Modify: `apps/shared/chartViewport.ts`
- Modify: `apps/shared/categoryNavigator.ts`
- Modify: `apps/shared/chartConfig.ts`
- Modify: `apps/admin/src/editor-components/chart/Attr.vue`
- Modify: `tools/chartGeometry.test.mjs`
- Modify: `tools/chartConfig.test.mjs`
- Modify: `tools/chartViewportRightLabelPolicy.test.mjs`

- [ ] **Step 1：写间距与容量单调性 RED。** 相同 800×360 容器中 `categoryGap=10` 必须比 `60` 产生更宽柱或更大可见容量；`seriesGap=0` 与 `80` 的组内像素间距必须不同；容器由 320 增至 800 时可见类目数不能下降。

```js
const dense = resolve({ width: 800, height: 360, categoryGapPercent: 10, seriesGapPercent: 0, categories: categories163 });
const loose = resolve({ width: 800, height: 360, categoryGapPercent: 60, seriesGapPercent: 80, categories: categories163 });
assert.ok(dense.bar.barWidth > loose.bar.barWidth || dense.navigator.visibleCount > loose.navigator.visibleCount);
assert.notEqual(dense.bar.seriesGap, loose.bar.seriesGap);
assert.ok(resolve({ width: 800, height: 360 }).navigator.visibleCount >= resolve({ width: 320, height: 360 }).navigator.visibleCount);
```

- [ ] **Step 2：写 21/163 与 slider RED。** 源 `series.data.length` 始终分别为 21/163；柱状图 navigator 为 horizontal，条形图为 vertical；可直接容纳全部类目时 `dataZoom` 不存在。

```js
assert.equal(column163.option.series[0].data.length, 163);
assert.equal(column163.geometry.navigator.orientation, 'horizontal');
assert.equal(horizontal163.option.series[0].data.length, 163);
assert.equal(horizontal163.geometry.navigator.orientation, 'vertical');
assert.equal(wideEnough.option.dataZoom, undefined);
```

- [ ] **Step 3：写右侧双 Y 轴实际 bbox RED。** 组合图中右轴标签属于折线 measure；每个右轴 label bbox 与折线 mark、slider 和容器边界均不相交。

```js
assert.deepEqual(option.yAxis[1].__measureIds, ['profitRate']);
for (const label of measuredRightAxisLabels) {
  assert.equal(intersectsAny(label.rect, measuredLineMarks), false);
  assert.equal(intersects(label.rect, measuredNavigatorRect), false);
  assert.equal(contains(containerRect, label.rect), true);
}
```

- [ ] **Step 4：运行三组 RED。**

Run: `pwsh -NoProfile -Command 'node tools/chartGeometry.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/chartConfig.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/chartViewportRightLabelPolicy.test.mjs'`

Expected: 至少一个新增像素/容量断言 FAIL；记录具体 fixture，不以修改期望值消除失败。

- [ ] **Step 5：修正共享空间求解。** 柱组几何由可用 category span、组数、`categoryGapPercent` 和 `seriesGapPercent` 求出；navigator 只改变窗口，不切片数据；右轴预留来自实际 label 宽度，折线系列明确绑定 `yAxisIndex:1`。

```ts
const occupiedSpan = categorySpan * (1 - categoryGapPercent / 100);
const divisor = barSeriesCount + Math.max(0, barSeriesCount - 1) * (seriesGapPercent / 100);
const autoBarWidth = divisor > 0 ? occupiedSpan / divisor : occupiedSpan;
const barWidth = widthMode === 'fixed' ? Math.min(fixedWidth, autoBarWidth) : autoBarWidth;
const seriesGap = barWidth * (seriesGapPercent / 100);
```

- [ ] **Step 6：保证属性入口和运行时同值。** `Attr.vue` 只写 `visual.bar.categoryGapPercent` 与 `visual.bar.seriesGapPercent`；`chartRuntimeOption.ts` 只规范化并传入共享 resolver，不在 UI 或 Renderer 再换算柱宽。

```ts
patchVisual({ bar: { ...vc.value.visual?.bar, categoryGapPercent: nextCategoryGap } });
patchVisual({ bar: { ...vc.value.visual?.bar, seriesGapPercent: nextSeriesGap } });
```

- [ ] **Step 7：运行聚焦门禁。**

Run: `pwsh -NoProfile -Command 'node tools/chartGeometry.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/chartConfig.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/chartViewportRightLabelPolicy.test.mjs'`

Expected: PASS；163 条源数据完整，宽组件容量大于窄组件，间距改变有实际像素证据，双轴无交叠。

- [ ] **Step 8：提交共享空间修复。**

```powershell
git add apps/shared/chartGeometry.ts apps/shared/chartViewport.ts apps/shared/categoryNavigator.ts apps/shared/chartConfig.ts apps/admin/src/editor-components/chart/Attr.vue tools/chartGeometry.test.mjs tools/chartConfig.test.mjs tools/chartViewportRightLabelPolicy.test.mjs
git commit -m "fix: align chart capacity with available geometry"
```

### Task 6：透明业务表面与退役项防回归

**Files:**
- Modify: `apps/shared/dashboardThemeRuntime.ts`
- Modify: `apps/shared/dashboardComponentSemantics.ts`
- Modify: `apps/admin/src/editor-components/metricCard/Component.vue`
- Modify: `apps/admin/src/editor-components/filter/Component.vue`
- Modify: `apps/admin/src/views/analysis/AnalysisTableEditorView.vue`
- Modify: `apps/portal/src/views/portal/PortalDashboardView.vue`
- Modify: `tools/dashboardNonEChartsTokens.test.mjs`
- Modify: `tools/chartRetiredControls.test.mjs`

- [ ] **Step 1：写透明与文字对比度 RED。** 管理端和门户中 metric/filter 外层 computed background 必须透明；正文相对实际画布背景对比度至少 4.5:1，控件内部可使用共享 control surface。

```js
for (const selector of ['[data-component-type="metricCard"]', '[data-component-type="filter"]']) {
  const sample = await sampleComponent(page, selector);
  assert.equal(sample.outerBackground, 'rgba(0, 0, 0, 0)');
  assert.ok(sample.minimumTextContrast >= 4.5);
}
```

- [ ] **Step 2：写退役项 RED。** 新写入 spec、属性面板、运行时 DOM 不得出现 `readingPolicy`、`labelDensity`、`themeRole` 控件、`7/21` 计数和左右图例；分析画布两侧不得渲染图表类型 badge。

```js
for (const source of productionSources) {
  assert.doesNotMatch(source, /readingPolicy|labelDensity/);
}
assert.doesNotMatch(chartAttrSource, /主题角色|themeRole/);
assert.doesNotMatch(runtimeText, /\b\d+\s*\/\s*\d+\b/);
assert.doesNotMatch(analysisCanvasTemplate, /pipeline-step-chart-type/);
```

- [ ] **Step 3：运行测试并确认 RED。**

Run: `pwsh -NoProfile -Command 'node tools/dashboardNonEChartsTokens.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/chartRetiredControls.test.mjs'`

Expected: FAIL 于真实 computed style 或分析画布 badge；测试 fixture 中的旧字段仅允许用于兼容读取断言。

- [ ] **Step 4：从共享语义 token 修复业务表面。** `metricCard/filter` 外层都返回 transparent；文字使用主题 `text.primary/secondary`，筛选控件内部使用 `control.surface`，避免通过降低 opacity 融合背景。

```ts
export function resolveDashboardComponentSurface(kind: DashboardComponentKind, theme: DashboardThemeRuntime) {
  if (kind === 'chart' || kind === 'metricCard' || kind === 'filter') {
    return { background: 'transparent', text: theme.text.primary, mutedText: theme.text.secondary };
  }
  return { background: theme.surface.component, text: theme.text.primary, mutedText: theme.text.secondary };
}
```

- [ ] **Step 5：删除分析画布两侧类型 badge。** 只删除画布/流程项占空间的 `pipeline-step-chart-type` 节点和 CSS；保留配置面板“图表类型”选择器、导入列表语义标签及 `data-chart-type` 测试钩子。

```vue
<span class="pipeline-step-title">{{ step.stepName }}</span>
<span class="pipeline-step-summary">{{ stepSummary(step) }}</span>
```

- [ ] **Step 6：运行防回归测试。**

Run: `pwsh -NoProfile -Command 'node tools/dashboardNonEChartsTokens.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/chartRetiredControls.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/analysisEditorResponsiveLayout.test.mjs'`

Expected: PASS；兼容 fixture 可包含旧字段，但生产 UI、新写入和最终运行时均不包含退役属性。

- [ ] **Step 7：提交表面和退役清理。**

```powershell
git add apps/shared/dashboardThemeRuntime.ts apps/shared/dashboardComponentSemantics.ts apps/admin/src/editor-components/metricCard/Component.vue apps/admin/src/editor-components/filter/Component.vue apps/admin/src/views/analysis/AnalysisTableEditorView.vue apps/portal/src/views/portal/PortalDashboardView.vue tools/dashboardNonEChartsTokens.test.mjs tools/chartRetiredControls.test.mjs tools/analysisEditorResponsiveLayout.test.mjs
git commit -m "fix: unify transparent business chart surfaces"
```

### Phase B 独立严格审查

- [ ] **Step 1：串行启动新的只读审查线程。** 提供 Phase B 三个提交、横条截图、间距前后像素值、163 类目首/中/尾窗、双轴 bbox 和透明表面对比度证据。
- [ ] **Step 2：六维审查必须覆盖所有正式主题。** 特别检查 rgba/渐变、低透明柱、正负/零/null/NaN、100×100、200×150、极宽极窄和五系列长标签。
- [ ] **Step 3：主线程按清单补 RED 并修复。** 不允许审查线程直接编辑；每个问题保留复现命令和修复后输出。
- [ ] **Step 4：同一线程复验到三档问题均为 0。** 批准证据必须包含真实 Canvas 或 SVG，不接受只有 option 快照。

## Phase C：三端一致、缩放状态与保存恢复

### Task 7：建立三端同输入同最终 signature 合同

**Files:**
- Create: `tools/chartThreeSurfaceGeometry.test.mjs`
- Modify: `apps/admin/src/editor-components/chart/Component.vue`
- Modify: `apps/admin/src/views/analysis/AnalysisTableEditorView.vue`
- Modify: `apps/portal/src/views/portal/PortalDashboardView.vue`
- Modify: `apps/shared/chartRuntimeOption.ts`
- Modify: `apps/shared/components/RuntimeChartRenderer.vue`

- [ ] **Step 1：写三端一致 RED。** 用同一 ChartSpec、ChartDataResult、ThemeRuntime、600×320 容器和同一 rendered measurement 分别构造 dashboard/analysis/portal 输入，断言最终 signature 深度相等。

```js
const signatures = ['dashboard', 'analysis', 'portal'].map((surface) =>
  resolveSurfaceFixture(surface, { spec, data, theme, container, rendered }).signature,
);
assert.deepEqual(signatures, [signatures[0], signatures[0], signatures[0]]);
```

- [ ] **Step 2：写端侧所有权 RED。** 三个页面不得 import `chartGeometry/chartViewport/categoryNavigator/chartRenderedMeasurement`，不得出现 `barWidth`、`minimumCategorySpan`、`safe-rail` 或本地 label placement 阈值。

- [ ] **Step 3：运行测试并确认 RED。**

Run: `pwsh -NoProfile -Command 'node tools/chartThreeSurfaceGeometry.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/chartGeometryOwnership.test.mjs'`

Expected: FAIL 并指出具体端侧分叉或缺失的 signature 暴露。

- [ ] **Step 4：统一三个页面的传参。** 页面只传 `spec/data/theme/container/presentation/selection`；`RuntimeChartRenderer` 在测试模式通过 `data-geometry-signature` 暴露最终 signature，不把 surface 名称传入 resolver。

```vue
<RuntimeChartRenderer
  :spec="chartSpec"
  :data="chartData"
  :theme="themeRuntime"
  :container="runtimeContainer"
  :presentation="runtimePresentation"
/>
```

- [ ] **Step 5：运行三端合同。**

Run: `pwsh -NoProfile -Command 'node tools/chartThreeSurfaceGeometry.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/chartGeometryOwnership.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/analysisChartAssetProducer.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/portalChartPresentation.test.mjs'`

Expected: PASS；相同 fixture 的三端 signature 完全一致，端侧无竞争性公式。

- [ ] **Step 6：提交三端合同。**

```powershell
git add tools/chartThreeSurfaceGeometry.test.mjs apps/admin/src/editor-components/chart/Component.vue apps/admin/src/views/analysis/AnalysisTableEditorView.vue apps/portal/src/views/portal/PortalDashboardView.vue apps/shared/chartRuntimeOption.ts apps/shared/components/RuntimeChartRenderer.vue tools/chartGeometryOwnership.test.mjs
git commit -m "test: enforce three-surface chart geometry parity"
```

### Task 8：完成 resize、窗口锚点、拖拽和刷新恢复

**Files:**
- Modify: `apps/shared/components/RuntimeChartRenderer.vue`
- Modify: `apps/shared/categoryNavigator.ts`
- Modify: `apps/admin/src/editor-components/canvas/EditorComponent.vue`
- Modify: `apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue`
- Modify: `apps/admin/src/views/dashboard-center/DashboardEditorView.vue`
- Modify: `apps/admin/src/stores/dashboardEditor.ts`
- Modify: `tools/runtimeChartTextVisibility.test.mjs`
- Modify: `tools/dashboardVueResizeIntegration.test.mjs`
- Modify: `tools/dashboardComponentResize.test.mjs`
- Modify: `tools/dashboardSaveStability.test.mjs`

- [ ] **Step 1：写 resize 与窗口锚点 RED。** 先拖动 163 类目到尾窗，再依次 resize 为 800×360、320×200、200×150、100×100；断言 ECharts 根不替换、raw 尾窗仍锚定、label key 仍指向尾窗 datum、每帧只 resize 一次。

```js
await chart.dispatchAction({ type: 'dataZoom', dataZoomId: 'dashboard-category-navigator', startValue: 150, endValue: 162 });
for (const [width, height] of [[800, 360], [320, 200], [200, 150], [100, 100]]) {
  await resizeHost(width, height);
  const state = await probe();
  assert.equal(state.sameChartRoot, true);
  assert.equal(state.visibleWindow.endRawIndex, 162);
  assert.equal(state.labelKeys.every((key) => Number(key.split(':')[1]) >= 150), true);
}
```

- [ ] **Step 2：写拖拽和持久化 RED。** 八个 handle 都可改变宽或高；最小 100×100，最大不超过父容器；拖动中尺寸预览更新；pointerup 只产生一个历史事务和一次保存；刷新后恢复相同 `sizeX/sizeY`。

```js
await dragHandle('se', { dx: 140, dy: 80 });
assert.deepEqual(await sizePreview(), { width: 540, height: 300 });
assert.equal((await editorEvents()).filter((event) => event.type === 'resize-commit').length, 1);
await reloadAndHydrate();
assert.deepEqual(await persistedComponentSize(), { sizeX: expectedSizeX, sizeY: expectedSizeY });
```

- [ ] **Step 3：运行聚焦测试并确认 RED。**

Run: `pwsh -NoProfile -Command 'node tools/runtimeChartTextVisibility.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/dashboardVueResizeIntegration.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/dashboardComponentResize.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/dashboardSaveStability.test.mjs'`

Expected: 至少一个新增尾窗、极端尺寸或刷新恢复断言 FAIL。

- [ ] **Step 4：让 Renderer 只保存共享 session。** ResizeObserver 以 `requestAnimationFrame` 合并尺寸突发；resize 新 generation 保留决策器 session 和 navigator raw window；过期 generation 测量结果直接丢弃。

```ts
if (pendingResizeFrame) cancelAnimationFrame(pendingResizeFrame);
pendingResizeFrame = requestAnimationFrame(() => {
  const windowAnchor = readCategoryWindowByRawIndex(chartRef.value?.chart);
  logicalSize.value = pendingLogicalSize;
  geometrySession.value = preserveWindowAnchor(geometrySession.value, windowAnchor);
  startGeometryGeneration('resize');
});
```

- [ ] **Step 5：规范化拖拽提交。** 保留现有 `EditorComponent.vue` 的 `requestAnimationFrame` 合并：拖动中 `updatePosition` 更新响应式尺寸以驱动图表实时适配，但只在 `transformStart` 保存起始矩形；松手 flush 最后一帧并触发 `transformEnd`，`DashboardEditorView.vue` 再以起始矩形调用 `commitComponentTransform`，因此一次拖拽只有一个历史快照和一个保存事务。保存 API 使用当前组件 payload，刷新 hydration 不二次换算。

```ts
resizeStartRect = componentRect();
emit('transformStart', { kind: 'resize', rect: resizeStartRect });
resizeCommitter.schedule(resizeComponentRect({
  start: resizeStartRect,
  direction,
  deltaPixels,
  gridSize: props.gridSize,
  canvasPixels,
  minimumPixels: 100,
  scale: props.scale,
}));
// pointerup: flush 后由父级用起始矩形归并为一次事务
resizeCommitter.flush();
emit('transformEnd', { kind: 'resize', rect: finalResizeRect });
store.commitComponentTransform(componentId, resizeStartRect);
```

- [ ] **Step 6：运行交互和保存门禁。**

Run: `pwsh -NoProfile -Command 'node tools/runtimeChartTextVisibility.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/dashboardVueResizeIntegration.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/dashboardComponentResize.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/dashboardSaveStability.test.mjs'`

Expected: PASS；尾窗不跳首窗，源数据不切片，拖拽不闪烁，保存/刷新尺寸一致。

- [ ] **Step 7：提交缩放状态闭环。**

```powershell
git add apps/shared/components/RuntimeChartRenderer.vue apps/shared/categoryNavigator.ts apps/admin/src/editor-components/canvas/EditorComponent.vue apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue apps/admin/src/views/dashboard-center/DashboardEditorView.vue apps/admin/src/stores/dashboardEditor.ts tools/runtimeChartTextVisibility.test.mjs tools/dashboardVueResizeIntegration.test.mjs tools/dashboardComponentResize.test.mjs tools/dashboardSaveStability.test.mjs
git commit -m "fix: preserve chart geometry across resize and reload"
```

### Phase C 独立严格审查

- [ ] **Step 1：串行启动新的只读审查线程。** 提供三端 signature 输出、尾窗 resize trace、八方向拖拽事件、保存请求和刷新后 hydration 证据。
- [ ] **Step 2：审查者独立操作看板编辑、分析表和门户。** 相同 fixture 必须得到相同最终 signature；检查 163 类目首/中/尾窗和四种尺寸。
- [ ] **Step 3：主线程逐项补 RED、修复、重跑。** 不接受仅靠 source regex 的视觉结论。
- [ ] **Step 4：同一线程复验到六维清零。** 审查批准后才进入 Phase D。

## Phase D：三端真实页面证据、全量门禁与 GitHub 备份

### Task 9：采集真实页面 SVG/Canvas 与交互证据

**Files:**
- Create: `tools/chartGeometryRealPageQa.mjs`
- Create: `artifacts/chart-geometry-final/visual-evidence.json`
- Modify: `tools/prototypeRealPageQa.mjs`

- [ ] **Step 1：写 QA 脚本的失败自检。** 在页面未启动、目标图表缺失、Canvas 空白、证据字段缺失或任一 overlap/contrast 断言失败时，脚本必须退出 1，不能只截图。

```js
const requiredEvidence = ['surface', 'viewport', 'signature', 'sourceCategoryCount', 'visibleRawWindow', 'paintedPixels', 'minimumContrast', 'overlaps', 'screenshot'];
for (const record of evidence.records) {
  for (const key of requiredEvidence) assert.ok(Object.hasOwn(record, key), `${record.surface} missing ${key}`);
  assert.ok(record.paintedPixels > 0);
  assert.ok(record.minimumContrast >= 4.5);
  assert.deepEqual(record.overlaps, []);
}
```

- [ ] **Step 2：运行自检并确认 RED。**

Run: `pwsh -NoProfile -Command 'node tools/chartGeometryRealPageQa.mjs --self-test'`

Expected: FAIL 于故意构造的空 Canvas、低对比度和重叠 fixture，并以自检摘要说明三个失败均被捕获。

- [ ] **Step 3：实现串行真实页面矩阵。** 依次访问管理端看板编辑、分析表编辑、看板预览和门户；依次而非并发测试 100×100、200×150、常规、极高极窄、极扁、21/163 类目、首/中/尾窗、所有正式主题和 `colorOpacity=0.1/0.5/1`。

```js
for (const surface of surfaces) {
  for (const fixture of fixtures) {
    await openSurface(page, surface, fixture);
    const record = await collectRenderedEvidence(page, surface, fixture);
    assertRenderedRecord(record);
    evidence.records.push(record);
  }
}
```

- [ ] **Step 4：保存可核验产物。** 每条记录包含最终 signature、源类目数、raw window、柱/标签/轴/navigator bbox、最小实际对比度、painted pixel 数、截图相对路径和运行 commit；Canvas 通过像素扫描证明非空，SVG 通过 bbox 和 DOM 数量证明只有一份标签。

- [ ] **Step 5：启动本地服务并执行 QA。** 若端口占用则只复用经健康检查属于本仓库的服务，否则为 admin/portal 选择空闲端口；进程日志写入 `.tmp/chart-geometry-qa/`，完成后正常终止本轮启动的进程。

Run: `pwsh -NoProfile -Command 'node tools/chartGeometryRealPageQa.mjs'`

Expected: PASS；生成 `artifacts/chart-geometry-final/visual-evidence.json` 和各 viewport PNG，所有记录 `paintedPixels > 0`、`minimumContrast >= 4.5`、`overlaps=[]`、`sourceCategoryCount` 保持 21/163。

- [ ] **Step 6：提交 QA 脚本和结构化证据。** 只提交 JSON 和必要代表截图；临时服务日志不提交。

```powershell
git add tools/chartGeometryRealPageQa.mjs tools/prototypeRealPageQa.mjs artifacts/chart-geometry-final/visual-evidence.json artifacts/chart-geometry-final/*.png
git commit -m "test: add three-surface chart geometry evidence"
```

### Task 10：串行全量验证、最终审查和 GitHub `main` 合并

**Files:**
- Modify only if a failing gate reveals an in-scope regression; every fix first receives a focused RED test.

- [ ] **Step 1：确认工作树范围。**

Run: `pwsh -NoProfile -Command 'git status --short; git diff --check; git log --oneline --decorate -12'`

Expected: `git diff --check` 退出 0；计划外用户文件保持原样，产品提交只包含本计划列出的文件。

- [ ] **Step 2：串行运行图表门禁。**

Run: `pwsh -NoProfile -Command 'npm run test:chart-geometry'`

Expected: PASS，包含 ownership、measurement、rendered labels、capacity、双轴、黑块与重影门禁。

- [ ] **Step 3：串行运行关联交互门禁。**

Run: `pwsh -NoProfile -Command 'node tools/chartRetiredControls.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/dashboardNonEChartsTokens.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/dashboardVueResizeIntegration.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/dashboardComponentResize.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/dashboardSaveStability.test.mjs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; node tools/chartThreeSurfaceGeometry.test.mjs'`

Expected: PASS。

- [ ] **Step 4：串行运行全量 test、build、lint。** 每条命令单独运行，上一条成功后才开始下一条，避免并发资源峰值。

Run: `pwsh -NoProfile -Command 'npm test'`

Expected: PASS。

Run: `pwsh -NoProfile -Command 'npm run build'`

Expected: PASS；schemas、backend、admin、portal 均构建成功。

Run: `pwsh -NoProfile -Command 'npm run lint'`

Expected: PASS。

- [ ] **Step 5：启动最终独立六维只读审查。** 使用全新审查线程，提供批准规格、从 `e70bd8bc` 到 HEAD 的产品 diff、所有命令输出、真实证据 JSON/截图及工作树状态。
- [ ] **Step 6：闭环最终问题。** 主线程为每个有效问题补 RED、最小修复、重跑聚焦和全量门禁，再交同一审查线程复验；Critical/Important/Minor 任一非 0 都不得发布。
- [ ] **Step 7：在审查批准后提交最后修复。** 先用下一条命令生成本计划允许的已修改文件交集并人工核对输出；它不会包含文档、`.planning`、临时目录或其他用户文件。

```powershell
$allowed = @(
  'apps/shared/chartRenderedMeasurement.ts',
  'apps/shared/horizontalBarLabelGeometry.ts',
  'apps/shared/chartGeometry.ts',
  'apps/shared/cartesianLabelLayout.ts',
  'apps/shared/chartConfig.ts',
  'apps/shared/chartRuntimeOption.ts',
  'apps/shared/chartViewport.ts',
  'apps/shared/categoryNavigator.ts',
  'apps/shared/dashboardThemeRuntime.ts',
  'apps/shared/dashboardComponentSemantics.ts',
  'apps/shared/components/HorizontalBarLabelLayer.vue',
  'apps/shared/components/RuntimeChartRenderer.vue',
  'apps/admin/src/editor-components/canvas/EditorComponent.vue',
  'apps/admin/src/editor-components/chart/Attr.vue',
  'apps/admin/src/editor-components/chart/Component.vue',
  'apps/admin/src/editor-components/metricCard/Component.vue',
  'apps/admin/src/editor-components/filter/Component.vue',
  'apps/admin/src/views/analysis/AnalysisTableEditorView.vue',
  'apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue',
  'apps/admin/src/views/dashboard-center/DashboardEditorView.vue',
  'apps/admin/src/stores/dashboardEditor.ts',
  'apps/portal/src/views/portal/PortalDashboardView.vue',
  'tools/chartGeometryOwnership.test.mjs',
  'tools/chartRenderedMeasurement.test.mjs',
  'tools/horizontalBarRenderedGeometry.test.mjs',
  'tools/chartThreeSurfaceGeometry.test.mjs',
  'tools/chartGeometryRealPageQa.mjs',
  'tools/chartGeometry.test.mjs',
  'tools/chartConfig.test.mjs',
  'tools/chartViewportRightLabelPolicy.test.mjs',
  'tools/horizontalBarLabelBackground.test.mjs',
  'tools/runtimeChartTextVisibility.test.mjs',
  'tools/dashboardVueResizeIntegration.test.mjs',
  'tools/dashboardComponentResize.test.mjs',
  'tools/dashboardSaveStability.test.mjs',
  'tools/dashboardNonEChartsTokens.test.mjs',
  'tools/chartRetiredControls.test.mjs',
  'tools/analysisEditorResponsiveLayout.test.mjs',
  'tools/prototypeRealPageQa.mjs',
  'package.json'
)
$changed = @(git diff --name-only | Where-Object { $_ -in $allowed })
$changed
if ($changed.Count -eq 0) { throw 'No final review fixes to commit' }
git add -- $changed
git commit -m "fix: close final chart geometry review findings"
```

如果最终审查没有产生代码修改，则跳过 Step 7，不创建空提交。执行前必须确认 `$changed` 输出只包含刚完成的审查修复；不允许改用 `git add .`。

- [ ] **Step 8：使用 GitHub 能力确认远端与认证。**

Run: `pwsh -NoProfile -Command 'gh auth status; git remote -v; git branch --show-current'`

Expected: GitHub 认证有效；当前分支为 `codex/integrate-c900-data-center`；`origin` 指向目标仓库。

- [ ] **Step 9：推送当前产品分支。**

Run: `pwsh -NoProfile -Command 'git push -u origin codex/integrate-c900-data-center'`

Expected: SUCCESS；远端分支指向本地已通过审查的 HEAD。

- [ ] **Step 10：创建 PR。**

Run: `pwsh -NoProfile -Command 'gh pr create --base main --head codex/integrate-c900-data-center --title "fix: complete unified chart geometry runtime" --body "Completes rendered-measurement-driven chart geometry, dense-category navigation, resize persistence, three-surface parity, and visual QA. All chart geometry tests, full tests, builds, lint, and independent six-dimension review pass."'`

Expected: SUCCESS 并返回 PR URL；若已有同 head PR，则读取并复用该 PR，不重复创建。

- [ ] **Step 11：确认 GitHub 检查通过并合并。**

Run: `pwsh -NoProfile -Command '$pr = @(gh pr list --head codex/integrate-c900-data-center --base main --state open --json number,url,state,statusCheckRollup | ConvertFrom-Json) | Select-Object -First 1; if (-not $pr) { throw ''Open PR not found'' }; $pr | ConvertTo-Json -Depth 8; $pending = @($pr.statusCheckRollup | Where-Object { $_.status -and $_.status -ne ''COMPLETED'' }); $failed = @($pr.statusCheckRollup | Where-Object { $_.conclusion -and $_.conclusion -notin @(''SUCCESS'',''NEUTRAL'',''SKIPPED'') }); if ($pending.Count -gt 0) { throw ''GitHub checks still running'' }; if ($failed.Count -gt 0) { throw ''GitHub checks failed'' }'`

Expected: 所有必需检查为 SUCCESS/NEUTRAL/SKIPPED，没有失败或仍运行的必需检查。

Run: `pwsh -NoProfile -Command '$prNumber = @(gh pr list --head codex/integrate-c900-data-center --base main --state open --json number | ConvertFrom-Json)[0].number; if (-not $prNumber) { throw ''Open PR not found'' }; gh pr merge $prNumber --merge'`

Expected: SUCCESS；PR 状态为 MERGED，远端 `main` 包含本轮已审查提交。

- [ ] **Step 12：验证远端备份。**

Run: `pwsh -NoProfile -Command 'git fetch origin main; $merged = @(gh pr list --head codex/integrate-c900-data-center --base main --state merged --json state,mergeCommit,url | ConvertFrom-Json) | Select-Object -First 1; if (-not $merged) { throw ''Merged PR not found'' }; $merged | ConvertTo-Json -Depth 4; git merge-base --is-ancestor HEAD origin/main'`

Expected: PR 为 MERGED，`git merge-base --is-ancestor` 退出 0；当前产品版本已在 GitHub `main` 保存。

## 3. 最终验收证据

- 横向条形图每个 datum 只有一个视觉标签；黑块、描边、阴影和重影均为 0。
- rgba、渐变、透明柱和 `colorOpacity=0.1/0.5/1` 使用实际合成像素，普通文字最小对比度不低于 4.5:1。
- outside、inside、safe rail 由同一共享最终决策产生；safe rail 与柱体交叠为 0。
- `100x100`、五系列长标签等物理不可行空间通过图形与标签同步滚动保持完整信息，不隐藏核心系列，不降到不可读字号。
- dataZoom 首/中/尾窗均使用 raw index，标签与真实 datum、柱体保持绑定。
- 21/163 类目源数组完整；柱状图横向 slider、条形图纵向 slider；空间足够时自动增加可见容量并取消多余 slider。
- 类目间距、组内间距在属性面板可调，并改变实际柱体像素几何。
- 右侧 Y 轴属于折线系列，轴标签与折线、slider 和边界不重叠。
- 图表、指标卡、筛选器外层与业务画布融合为透明背景，正文对比度仍达标。
- 图表字体统一使用 `SimSun, "宋体", STSong, serif`；图例不占左右绘图区。
- `readingPolicy`、`labelDensity`、`7/21`、主题角色控件和画布两侧图表类型 badge 不回归。
- 看板编辑、分析表编辑和门户对相同输入及测量产生相同最终 geometry signature。
- 八方向拖拽、极端比例、resize、防抖、尾窗锚点、保存和刷新恢复全部有浏览器证据。
- `npm run test:chart-geometry`、关联门禁、`npm test`、`npm run build`、`npm run lint` 全部通过。
- 每个 Phase 及最终审查均由独立只读线程六维批准，Critical/Important/Minor 均为 0。
- GitHub PR 已合入 `main`，远端 ancestry 验证通过。
