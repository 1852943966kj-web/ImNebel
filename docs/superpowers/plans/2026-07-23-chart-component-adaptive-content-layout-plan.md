# 图表组件自适应内容布局 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 图表组件宽高变化时，依据实际可用绘图区动态调整图形尺寸、数据间距、标签、坐标轴、图例和类目导航；完整保留原始数据与系列，在无法同屏容纳全部类目时通过可操作窗口保持全部数据可访问，同时修复柱间距失效、横条标签僵化、轴区遮挡及业务布局非图表组件表面不一致问题。

**Architecture:** 新增纯函数 `chartAdaptiveLayout` 作为尺寸和数据密度策略层，输出自适应模式、柱形几何、文字下限、图例策略、坐标轴策略和类目最小槽位；`chartViewport` 继续唯一负责空间预算，`categoryNavigator` 唯一负责类目窗口。导航容量属于布局状态，用户当前窗口属于交互状态，两者分离后按实际类目轴生成横向或纵向滑动轴，并在缩放时保持当前焦点或窗口锚点。`cartesianLabelLayout` 唯一负责数据标签坐标；编辑器容器只负责自由缩放、边界、尺寸预览和变更提交，ECharts 运行时只负责根据稳定后的容器尺寸重绘；业务表面透明由共享主题策略统一决定。

**Tech Stack:** TypeScript、Vue 3、Pinia、ECharts 6、vue-echarts、ResizeObserver、requestAnimationFrame、Node.js `assert`、esbuild、Playwright、PowerShell 7、npm。

---

## 一、需求解释与产品合同

用户原话：

> 图表组件内区域数据之间的间距和渲染大小，应该随该组件画布区缩放自动动态调整以显示所有原定数据内容。

本计划把“显示所有原定数据内容”拆为三个不可混淆的层次：

1. **数据存在性完整。** 图表 option 中的类目数组、每个系列数据数组和源索引映射不得因为缩放被切片、聚合、抽样或删除。
2. **当前窗口可读。** 当前可见窗口内的类目、系列、数据标签和轴文字不能重叠、裁切或被导航器遮挡。
3. **全集可访问。** 当容器不足以同屏显示全集时，自动出现横向或纵向类目导航；用户可以到达首个、末个和任意中间类目，缩放不得改变数据身份。

由此明确拒绝以下伪适配：

- 通过隐藏原始系列、删除数据标签或仅显示前 N 条制造“清晰”。
- 通过把字号无限缩小到不可阅读制造“全部显示”。
- 通过固定 `barMaxWidth` 让宽容器留下大片空白。
- 通过全组件 `opacity` 实现透明，导致文字和交互控件一起变淡。
- 在 `100x100` 或极端比例下承诺所有标题、轴、图例、全部类目标签同时出现。

## 二、基于实际产品的验收标准

### 2.1 数据与导航硬标准

- 所有图表尺寸下，`xAxis/yAxis.data.length`、每个 `series.data.length` 与源数据一致。
- 类目窗口容量由可用绘图区、最长类目标签、最长数值标签、系列数和最低视觉字号共同计算，不使用固定“显示 7/21”策略。
- 能同屏容纳时不显示导航器；不能容纳时只显示一个系统导航器。
- 导航器是否出现只由 `sourceCategoryCount > currentCapacity` 决定，不使用 7、21、163 等固定类目阈值；组件缩小时容量下降并自动出现，放大到可容纳全集时自动消失。
- 导航方向由实际类目轴决定：类目轴为 X 轴时使用可左右移动的横向滑动轴，类目轴为 Y 轴时使用可上下移动的纵向滑动轴；图表方向或轴角色变化后必须同步换向。
- 缩放引起 `visibleCount` 变化时，优先保持焦点类目；没有焦点时保持窗口的首端、尾端或中心锚点，并将 `startValue/endValue` 钳制在源数据范围内，不能每次跳回第一个类目。
- 导航容量是尺寸布局状态，用户窗口位置是运行时交互状态；导航器暂时消失时仍保留交互锚点，再次出现时恢复到同一数据邻域，但该临时位置不写入图表视觉配置。
- 横向和纵向滑动轴都拥有独立布局带，不覆盖类目轴标签、数值轴标签、首尾图形或数据标签；最小窗口容量为 1。
- 当前窗口内所有类目标签保持原文且可区分；导航到尾端后最后一个源类目和对应系列数据可见。

### 2.2 几何与可读性硬标准

- 图形、轴标签、数据标签、图例、标题和导航器不得越出组件内容区。
- 当前窗口内文字包围盒不得相交；数据标签不得覆盖数值轴标签。
- 视觉字号下限：正文、轴标签和数据标签不低于 9 px，标题不低于 11 px；低于容量时减少窗口类目数，而不是继续缩字。
- 自动柱形模式下，单类目柱组占类目槽位宽度的目标范围为 56% 到 86%；用户显式间距设置优先，但仍受不重叠和最小柱宽约束。
- 横向条形数据标签逐数据决定位置：外侧可容纳则置于条形末端外侧；否则置于条形末端内侧；不能全局强制 `inside`。
- 数值轴刻度可以随尺寸减少，但源系列和当前窗口类目不得因紧凑模式消失。

### 2.3 自适应模式

模式由实际视觉绘图区决定，不直接用卡片外框宽度判断：

- `regular`：绘图区足够，显示完整轴、标题和可容纳的图例；宽扁容器允许图例移到右侧。
- `compact`：保留轴、当前窗口标签和全部系列；减少数值轴刻度；图例变成单行滚动或紧凑底栏。
- `micro`：容器仍不空白、不报错、不裁切；至少显示一个原始类目窗口和全部原始系列，全集通过导航访问；可隐藏非核心轴名称和图例文字，但系列身份必须通过焦点详情或可访问文本获得。

编辑器允许的最小外框为 `100x100` 逻辑像素；该尺寸只承诺 `micro` 合同，不承诺普通图表的全部说明元素同屏出现。

### 2.4 缩放与持久化硬标准

- 八个方向均可独立调整宽高，不锁定比例；最小 `100x100`，最大不超过画布边界。
- 缩放期间显示 `宽 x 高` 实时尺寸；每个动画帧最多提交一次几何更新。
- 松手后 200 ms 内完成最终布局稳定；不得出现空白 canvas、明显闪烁或控制台错误。
- 当前产品采用显式保存语义：点击保存后刷新、重新进入编辑器、预览和发布端必须恢复相同尺寸；未保存刷新不承诺恢复，但必须保持现有脏状态提醒逻辑。

### 2.5 业务布局表面硬标准

- 业务布局中的 chart、metricCard 和 filter 外壳统一透明、无外框阴影。
- 指标值和标签保持 100% 不透明；不能通过父元素透明度降低表面。
- 筛选器的容器透明，但输入框、日期框、选择框保留局部控件底色、边框和焦点环。
- 普通文字对其实际背景的对比度至少为 4.5:1；复杂背景下优先加局部控件衬底或文本描边，不恢复整张白色卡片。

## 三、现状溯源和本计划边界

已经存在且应复用：

- `apps/shared/categoryNavigator.ts` 已建立系统类目导航器。
- `apps/shared/chartViewport.ts` 已建立尺寸预算和导航带。
- `apps/shared/cartesianLabelLayout.ts` 已建立局部标签求解器。
- `apps/admin/src/editor-components/canvas/EditorComponent.vue` 已有八方向缩放手柄和画布边界限制。
- `RuntimeChartRenderer.vue` 和 `vue-echarts` 已有尺寸观察与自动 resize。
- 保存载荷已经包含 `x/y/sizeX/sizeY`。

仍未闭环并纳入本计划：

- `barGap/barCategoryGap` 在旧配置中存在，但没有进入新版 `ChartVisualSpec` 运行链路。
- 默认 `barMaxWidth` 使宽卡片中的柱形无法随空间增长。
- 横条图 `auto` 被强制转成 `inside`，水平标签求解器又固定使用条形中心。
- 双数值轴标签放进绘图区，与首尾柱形和数据标签争夺同一区域。
- 图例只在底部显示或隐藏，没有基于宽高比自适应。
- metricCard/filter 外壳仍使用组件表面，filter 内部重复叠加背景。
- 编辑器最小尺寸仍是固定 4 网格单位，没有尺寸预览、逐帧节流和 resize-end 快照。
- 现有前端测试没有覆盖柱间距配置往返、逐数据标签位置、真实缩放过程和保存后尺寸恢复的完整闭环。

## 四、文件职责

- Create: `apps/shared/chartAdaptiveLayout.ts`：纯函数，输出 mode、柱形几何、图例、轴刻度密度和最低视觉字号。
- Create: `apps/admin/src/editor-components/canvas/componentResize.ts`：纯函数，计算动态最小尺寸、八方向矩形和画布边界。
- Modify: `packages/schemas/src/chart-runtime.ts`：为 `ChartVisualSpec.bar` 增加显式间距和最大柱宽合同。
- Modify: `packages/schemas/src/dashboard-sync.ts`：保证新增字段同步、发布和旧配置迁移。
- Modify: `apps/shared/chartRuntimeOption.ts`：在 ChartSpec 与旧 renderer 配置之间无损传递柱形几何。
- Modify: `apps/shared/chartConfig.ts`：消费自适应策略，删除固定柱宽，接入逐数据横条标签和图例策略。
- Modify: `apps/shared/chartViewport.ts`：建立轴、标签、图例、导航器互斥的安全区。
- Modify: `apps/shared/categoryNavigator.ts`：让容量计算消费最低视觉字号和最终可用绘图区；分离容量与交互窗口状态，按真实类目轴换向并在缩放时保持焦点/首尾/中心锚点。
- Modify: `apps/shared/cartesianLabelLayout.ts`：支持水平标签 outside-end/inside-end 的逐数据决策。
- Modify: `apps/shared/components/RuntimeChartRenderer.vue`：合并尺寸更新节奏，暴露自适应模式和稳定 QA 属性。
- Modify: `apps/admin/src/editor-components/chart/Component.vue`：删除重复尺寸观察责任，只传角色和画布缩放信息。
- Modify: `apps/admin/src/editor-components/chart/Attr.vue`：提供有语义的柱形间距和最大柱宽设置。
- Modify: `apps/shared/dashboardThemeRuntime.ts`：统一业务布局组件表面策略。
- Modify: `apps/admin/src/editor-components/filter/Component.vue`：透明容器与不透明控件分层。
- Modify: `apps/admin/src/editor-components/canvas/EditorComponent.vue`：接入纯 resize 求解、rAF 更新、尺寸预览和结束事件。
- Modify: `apps/admin/src/views/dashboard-center/DashboardEditorView.vue`：在 transform end 记录撤销快照并保持保存语义。
- Modify: `apps/admin/src/stores/dashboardEditor.ts`：提供一次性组件几何提交和保存基线支持。
- Create: `tools/chartAdaptiveLayout.test.mjs`、`tools/dashboardComponentResize.test.mjs`。
- Modify: `tools/chartConfig.test.mjs`、`tools/chartViewport.test.mjs`、`tools/cartesianChartReadability.test.mjs`、`tools/chartRuntime2.test.mjs`、`tools/dashboardNonEChartsTokens.test.mjs`、`tools/dashboardSaveStability.test.mjs`、`tools/dashboardRealPageVisualQa.test.mjs`、`tools/dashboardFinalVisualQa.mjs`、`tools/dashboardFinalVisualQaGeometry.mjs`。

## 五、执行与审查约束

- 所有命令使用 `pwsh -NoProfile -Command '...'`；不得传 `sandbox_permissions`。
- 当前工作树含用户的无关文件；不得 reset、checkout、clean、删除或暂存无关改动。
- 测试、构建、浏览器验证和审查严格串行；同一时间最多一个审查线程，避免并发请求和 429。
- 遇到 429 不进行自动重试循环；保留现场，等待服务恢复后从最后一个完成步骤继续。
- 每个阶段均使用新的独立只读审查线程；审查者禁止修改文件，只输出问题清单和证据。
- 主线程修复 Critical、Important、Minor 全部有效问题后，交回同一阶段审查线程复验；审查书面确认六维全部通过后才能进入下一阶段。

---

### Task 1: 建立统一自适应策略合同

**Files:**
- Create: `apps/shared/chartAdaptiveLayout.ts`
- Create: `tools/chartAdaptiveLayout.test.mjs`
- Modify: `apps/shared/chartViewport.ts`
- Test: `tools/chartAdaptiveLayout.test.mjs`

- [ ] **Step 1: 写失败测试，锁定模式、柱形占用率和图例策略。**

```js
const regular = resolveChartAdaptiveLayout({
  chartType: 'combo', categoryAxis: 'x', visualWidth: 720, visualHeight: 360,
  plotWidth: 640, plotHeight: 276, categoryCount: 6, seriesCount: 3,
  longestCategoryWidth: 48, longestValueLabelWidth: 58,
});
assert.equal(regular.mode, 'regular');
assert.equal(regular.legend.position, 'right');
assert.equal(regular.axis.valueSplitNumber, 5);
assert.equal(regular.text.axisFontSize >= 9, true);

const compact = resolveChartAdaptiveLayout({
  chartType: 'combo', categoryAxis: 'x', visualWidth: 240, visualHeight: 170,
  plotWidth: 184, plotHeight: 98, categoryCount: 21, seriesCount: 3,
  longestCategoryWidth: 64, longestValueLabelWidth: 58,
});
assert.equal(compact.mode, 'compact');
assert.equal(compact.legend.mode, 'scroll');
assert.equal(compact.axis.valueSplitNumber, 3);
assert.equal(compact.navigator.orientation, 'horizontal');
assert.equal(compact.navigator.minimumCategorySpan >= 32, true);

const micro = resolveChartAdaptiveLayout({
  chartType: 'bar', categoryAxis: 'x', visualWidth: 100, visualHeight: 100,
  plotWidth: 72, plotHeight: 48, categoryCount: 163, seriesCount: 2,
  longestCategoryWidth: 80, longestValueLabelWidth: 70,
});
assert.equal(micro.mode, 'micro');
assert.equal(micro.legend.visible, false);
assert.equal(micro.minimumVisibleCategories, 1);
assert.equal(micro.preserveAllSeries, true);
```

- [ ] **Step 2: 运行 RED。**

Run: `pwsh -NoProfile -Command 'node tools/chartAdaptiveLayout.test.mjs'`

Expected: FAIL，无法导入 `chartAdaptiveLayout.ts`。

- [ ] **Step 3: 创建窄类型接口和纯函数。**

```ts
export type ChartAdaptiveMode = 'regular' | 'compact' | 'micro';

export type ChartAdaptiveLayoutInput = {
  chartType: string;
  categoryAxis: 'x' | 'y';
  visualWidth: number;
  visualHeight: number;
  plotWidth: number;
  plotHeight: number;
  categoryCount: number;
  seriesCount: number;
  longestCategoryWidth: number;
  longestValueLabelWidth: number;
};

export type ChartAdaptiveLayout = {
  mode: ChartAdaptiveMode;
  text: { axisFontSize: number; labelFontSize: number; titleFontSize: number };
  axis: { valueSplitNumber: number; showNames: boolean; reserveOutsideLabels: boolean };
  legend: { visible: boolean; position: 'right' | 'bottom' | 'none'; mode: 'plain' | 'scroll' };
  bar: { autoWidth: boolean; targetOccupancy: number; minimumWidth: number };
  navigator: {
    categoryAxis: 'x' | 'y';
    orientation: 'horizontal' | 'vertical';
    minimumCategorySpan: number;
  };
  minimumVisibleCategories: number;
  preserveAllSeries: true;
};

export function resolveChartAdaptiveLayout(input: ChartAdaptiveLayoutInput): ChartAdaptiveLayout {
  const micro = input.plotWidth < 96 || input.plotHeight < 64;
  const compact = !micro && (input.plotWidth < 280 || input.plotHeight < 150);
  const mode = micro ? 'micro' : compact ? 'compact' : 'regular';
  const wide = input.plotWidth / Math.max(1, input.plotHeight) >= 1.7;
  return {
    mode,
    text: {
      axisFontSize: mode === 'regular' ? 10 : 9,
      labelFontSize: mode === 'regular' ? 10 : 9,
      titleFontSize: mode === 'regular' ? 13 : 11,
    },
    axis: {
      valueSplitNumber: mode === 'regular' ? 5 : mode === 'compact' ? 3 : 2,
      showNames: mode !== 'micro',
      reserveOutsideLabels: mode !== 'micro',
    },
    legend: mode === 'micro'
      ? { visible: false, position: 'none', mode: 'scroll' }
      : { visible: input.seriesCount > 1, position: wide ? 'right' : 'bottom', mode: compact ? 'scroll' : 'plain' },
    bar: { autoWidth: true, targetOccupancy: compact ? 0.78 : 0.68, minimumWidth: 4 },
    navigator: {
      categoryAxis: input.categoryAxis,
      orientation: input.categoryAxis === 'y' ? 'vertical' : 'horizontal',
      minimumCategorySpan: input.categoryAxis === 'y'
        ? Math.max(26, 9 * 2.4)
        : Math.max(32, input.longestCategoryWidth + 10, input.longestValueLabelWidth * 1.15),
    },
    minimumVisibleCategories: 1,
    preserveAllSeries: true,
  };
}
```

- [ ] **Step 4: 让 `chartViewport` 接收已解析策略，不再重复判断 tiny/compact。** 返回值增加 `mode` 和 `safePlot`；所有尺寸比较使用 `logicalSize * renderScale` 后的视觉像素。视口只把最终绘图区和 `navigator.minimumCategorySpan` 交给导航器，不保存用户的 `startValue/endValue`。

- [ ] **Step 5: 运行 GREEN 和现有 viewport 回归。**

Run: `pwsh -NoProfile -Command 'node tools/chartAdaptiveLayout.test.mjs'`

Run: `pwsh -NoProfile -Command 'node tools/chartViewport.test.mjs'`

Expected: PASS；旧导航容量和新模式断言同时通过。

- [ ] **Step 6: 仅暂存本任务文件并提交。**

Run: `pwsh -NoProfile -Command 'git add -- apps/shared/chartAdaptiveLayout.ts apps/shared/chartViewport.ts tools/chartAdaptiveLayout.test.mjs tools/chartViewport.test.mjs'`

Run: `pwsh -NoProfile -Command 'git commit -m "feat: define adaptive chart layout policy"'`

### Task 2: 修通柱形间距、最大柱宽和 ChartSpec 往返

**Files:**
- Modify: `packages/schemas/src/chart-runtime.ts`
- Modify: `packages/schemas/src/dashboard-sync.ts`
- Modify: `apps/shared/chartRuntimeOption.ts`
- Modify: `apps/shared/chartConfig.ts`
- Modify: `apps/admin/src/editor-components/chart/Component.vue`
- Modify: `apps/admin/src/editor-components/chart/Attr.vue`
- Modify: `tools/chartRuntime2.test.mjs`
- Modify: `tools/chartConfig.test.mjs`
- Test: `tools/chartConfig.test.mjs`

- [ ] **Step 1: 写配置往返失败测试。**

```js
const spec = migrateLegacyChartConfigToSpec({
  chartId: 'bar-gap',
  viewConfig: {
    chartType: 'bar', xField: ['category'], yFields: [{ field: 'sales' }],
    barGap: '12%', barCategoryGap: '8%', barMaxWidth: 72,
  },
  dataSource: { kind: 'dataset', datasetId: 'dataset-1' },
});
assert.equal(spec.visual.bar.gapPercent, 12);
assert.equal(spec.visual.bar.categoryGapPercent, 8);
assert.equal(spec.visual.bar.maxWidth, 72);

const legacy = runtimeSpecToLegacyChartConfig(spec);
assert.equal(legacy.barGap, '12%');
assert.equal(legacy.barCategoryGap, '8%');
assert.equal(legacy.customStyle.barMaxWidth, 72);
```

- [ ] **Step 2: 运行 RED。**

Run: `pwsh -NoProfile -Command 'node tools/chartRuntime2.test.mjs'`

Expected: FAIL，`ChartVisualSpec.bar` 没有间距字段或运行桥接返回默认值。

- [ ] **Step 3: 扩展共享 schema。**

```ts
bar?: {
  radius?: number;
  maxWidth?: number | 'auto';
  gapPercent?: number;
  categoryGapPercent?: number;
  fillMode?: 'solid' | 'gradient' | 'glass';
};
```

迁移规则：百分比字符串解析成有限数值；`gapPercent` 限制到 `0..100`，`categoryGapPercent` 限制到 `0..80`；旧负数间距读取时归一为 0，避免系列重叠产生误读。

- [ ] **Step 4: 在 `runtimeSpecToLegacyChartConfig()` 无损回写。**

```ts
barGap: visual.bar?.gapPercent === undefined ? undefined : `${visual.bar.gapPercent}%`,
barCategoryGap: visual.bar?.categoryGapPercent === undefined
  ? undefined
  : `${visual.bar.categoryGapPercent}%`,
customStyle: {
  ...visualCustomStyle,
  ...(typeof visual.bar?.maxWidth === 'number' ? { barMaxWidth: visual.bar.maxWidth } : {}),
},
```

- [ ] **Step 5: 用槽位计算自动柱宽，删除普通模式固定 44 px 上限。** 自动模式使用：

```ts
const slotWidth = viewport.plotWidth / Math.max(1, visibleCategoryCount);
const groupWidth = slotWidth * adaptive.bar.targetOccupancy;
const autoMaxWidth = Math.max(
  adaptive.bar.minimumWidth,
  groupWidth / Math.max(1, barSeriesCount),
);
const resolvedBarMaxWidth = configuredMaxWidth ?? autoMaxWidth;
```

用户配置只控制上限和间距，不能让柱组超过类目槽位或与相邻类目重叠。

- [ ] **Step 6: 重写属性面板的可理解控件。** 显示“类目组间距”“组内系列间距”“柱宽模式”；柱宽模式为自动/固定，固定时显示 `8..96 px` 数值。条形图也使用同一几何合同。

- [ ] **Step 7: 增加宽窄容器断言。** 6 类目宽图、21 类目中图和 163 类目导航图分别断言源数组完整，且自动 `barMaxWidth` 随可见槽位变化；用户固定 24 px 时始终不超过 24。

- [ ] **Step 8: 运行 GREEN。**

Run: `pwsh -NoProfile -Command 'npm run build:schemas'`

Run: `pwsh -NoProfile -Command 'node tools/chartRuntime2.test.mjs'`

Run: `pwsh -NoProfile -Command 'node tools/chartConfig.test.mjs'`

Expected: PASS；12%/8%/72 从编辑配置到 ECharts series 全链路一致，宽图柱形不再因固定 44 px 留下异常空白。

- [ ] **Step 9: 仅暂存本任务文件并提交。**

Run: `pwsh -NoProfile -Command 'git add -- packages/schemas/src/chart-runtime.ts packages/schemas/src/dashboard-sync.ts apps/shared/chartRuntimeOption.ts apps/shared/chartConfig.ts apps/admin/src/editor-components/chart/Component.vue apps/admin/src/editor-components/chart/Attr.vue tools/chartRuntime2.test.mjs tools/chartConfig.test.mjs'`

Run: `pwsh -NoProfile -Command 'git commit -m "fix: preserve adaptive bar geometry settings"'`

### 阶段 A 独立严格审查：合同与柱形几何

- [ ] **Step 1: 启动新的只读审查线程。** 提供 Task 1-2 需求合同、阶段起止 SHA、diff、RED/GREEN 输出；明确“不得修改任何文件、不得提交代码”。
- [ ] **Step 2: 要求审查者从六方面出具证据。** 需求完整性检查三层数据合同；逻辑正确性检查 ChartSpec 往返和 auto/fixed 优先级；边界检查 0/1/2/6/21/84/163 类目、1/2/3 系列、100x100、极宽极扁；代码质量检查职责是否重复；测试覆盖检查失败测试是否真实失败；实际运行结果检查宽图柱占用率和配置即时生效。
- [ ] **Step 3: 主线程整理 Critical/Important/Minor 修复清单。** 只修复有效问题，串行重跑 Task 1-2 命令，把修复 diff 和新输出交回同一审查线程。
- [ ] **Step 4: 只有审查者书面确认六维通过且问题清单为空后，进入 Task 3。**

### Task 3: 实现条形图逐数据标签位置

**Files:**
- Modify: `apps/shared/cartesianLabelLayout.ts`
- Modify: `apps/shared/chartConfig.ts`
- Modify: `tools/cartesianChartReadability.test.mjs`
- Modify: `tools/chartConfig.test.mjs`
- Test: `tools/cartesianChartReadability.test.mjs`

- [ ] **Step 1: 写纯几何失败测试。**

```js
const outside = resolveHorizontalBarLabelPlacement({
  rect: { x: 40, y: 20, width: 70, height: 18 },
  labelRect: { width: 48, height: 12 },
  plot: { left: 40, right: 300, top: 10, bottom: 180 },
  distance: 4,
});
assert.equal(outside.placement, 'outside-end');
assert.equal(outside.align, 'left');
assert.equal(outside.x, 114);

const inside = resolveHorizontalBarLabelPlacement({
  rect: { x: 40, y: 20, width: 252, height: 18 },
  labelRect: { width: 48, height: 12 },
  plot: { left: 40, right: 300, top: 10, bottom: 180 },
  distance: 4,
});
assert.equal(inside.placement, 'inside-end');
assert.equal(inside.align, 'right');
assert.equal(inside.x <= 288, true);
```

再增加负值、零值、标签宽于条形、标签接近右边界、导航窗口首尾五组用例。

- [ ] **Step 2: 运行 RED。**

Run: `pwsh -NoProfile -Command 'node tools/cartesianChartReadability.test.mjs'`

Expected: FAIL，缺少 `resolveHorizontalBarLabelPlacement` 或标签仍在条形中心。

- [ ] **Step 3: 扩展标签结果类型并实现逐数据求解。**

```ts
export type HorizontalBarLabelPlacement = {
  placement: 'outside-end' | 'inside-end';
  x: number;
  y: number;
  align: 'left' | 'right';
  verticalAlign: 'middle';
};

export type HorizontalBarLabelInput = {
  rect: { x: number; y: number; width: number; height: number };
  labelRect: { width: number; height: number };
  plot: { left: number; right: number; top: number; bottom: number };
  distance: number;
};

export function resolveHorizontalBarLabelPlacement(input: HorizontalBarLabelInput) {
  const positive = input.rect.width >= 0;
  const end = positive ? input.rect.x + input.rect.width : input.rect.x;
  const outsideFits = positive
    ? end + input.distance + input.labelRect.width <= input.plot.right
    : end - input.distance - input.labelRect.width >= input.plot.left;
  if (outsideFits) {
    return {
      placement: 'outside-end' as const,
      x: positive ? end + input.distance : end - input.distance,
      y: input.rect.y + input.rect.height / 2,
      align: positive ? 'left' as const : 'right' as const,
      verticalAlign: 'middle' as const,
    };
  }
  return {
    placement: 'inside-end' as const,
    x: positive ? Math.min(input.plot.right, end - input.distance) : Math.max(input.plot.left, end + input.distance),
    y: input.rect.y + input.rect.height / 2,
    align: positive ? 'right' as const : 'left' as const,
    verticalAlign: 'middle' as const,
  };
}
```

- [ ] **Step 4: 删除横条 `auto -> inside` 的全局归一。** `auto` 保持为自适应语义；ECharts series 设置稳定的主文字色和 2 px 对比描边，位置完全由 `labelLayout` 逐 datum 返回。

- [ ] **Step 5: 运行 GREEN。**

Run: `pwsh -NoProfile -Command 'node --test tools/cartesianChartReadability.test.mjs tools/chartConfig.test.mjs'`

Expected: PASS；短条标签使用外侧空白，长条标签进入末端内部，所有标签保持完整原文且不越界。

- [ ] **Step 6: 提交。**

Run: `pwsh -NoProfile -Command 'git add -- apps/shared/cartesianLabelLayout.ts apps/shared/chartConfig.ts tools/cartesianChartReadability.test.mjs tools/chartConfig.test.mjs'`

Run: `pwsh -NoProfile -Command 'git commit -m "fix: adapt horizontal bar labels per datum"'`

### Task 4: 重建轴、标签、图例和导航器安全区

**Files:**
- Modify: `apps/shared/chartViewport.ts`
- Modify: `apps/shared/categoryNavigator.ts`
- Modify: `apps/shared/chartConfig.ts`
- Modify: `apps/shared/components/RuntimeChartRenderer.vue`
- Modify: `tools/chartViewport.test.mjs`
- Modify: `tools/chartConfig.test.mjs`
- Modify: `tools/cartesianChartReadability.test.mjs`
- Test: `tools/chartViewport.test.mjs`

- [ ] **Step 1: 写缩小、放大、换向和导航尾端的失败测试。** 构造 `240x170` 双轴组合图，断言左/右轴标签宽度进入各自 gutter，导航器在 x 标签下方，首尾数据标签均在 `safePlot` 内；再用中等类目集覆盖缩小后出现、放大到实际容量可覆盖全集后消失、再次缩小恢复原数据邻域，用 163 类目覆盖父画布达到上限但容量仍不足时 slider 持续存在，以及 category axis 从 X 切换到 Y 后从左右滑动变为上下滑动。

```js
assert.equal(compact.axes.yLeft.inside, false);
assert.equal(compact.axes.yRight.inside, false);
assert.equal(compact.grid.left >= compact.axes.yLeft.labelWidth + compact.axes.yLeft.margin, true);
assert.equal(compact.grid.right >= compact.axes.yRight.labelWidth + compact.axes.yRight.margin, true);
assert.equal(compact.navigator.option.bottom < compact.grid.bottom, true);
assert.equal(compact.safePlot.left >= compact.grid.left, true);
assert.equal(compact.safePlot.right <= compactWidth - compact.grid.right, true);

const resized = reconcileCategoryWindow({
  categoryCount: 163,
  visibleCount: 12,
  previous: { startValue: 70, endValue: 90 },
});
assert.equal(resized.startValue <= 80 && resized.endValue >= 80, true);

const tail = reconcileCategoryWindow({
  categoryCount: 163,
  visibleCount: 5,
  previous: { startValue: 142, endValue: 162 },
});
assert.deepEqual(tail, { startValue: 158, endValue: 162, anchor: 'end' });
```

- [ ] **Step 2: 运行 RED。**

Run: `pwsh -NoProfile -Command 'node tools/chartViewport.test.mjs'`

Expected: FAIL，当前双轴仍为 inside 或安全区不存在。

- [ ] **Step 3: 明确空间所有权。** `chartViewport` 按下列顺序预算：标题/顶部覆盖层、左右数值轴、类目轴标签、图例、导航器、最后才是 safePlot。任何层不得通过负 margin 回到另一层；横向 slider 使用底部独立带，纵向 slider 使用右侧独立带，二者均不得侵入轴标签或图形区。

```ts
type ChartSafePlot = { left: number; top: number; right: number; bottom: number; width: number; height: number };
type EChartsGrid = {
  top: number; right: number; bottom: number; left: number;
  containLabel: false; outerBoundsMode: 'none';
};
type AxisLayout = {
  x: { labelBand: number; margin: number; inside: boolean };
  yLeft: { labelWidth: number; margin: number; inside: boolean };
  yRight: { labelWidth: number; margin: number; inside: boolean };
};
type ResolvedLegendLayout = {
  visible: boolean; position: 'right' | 'bottom' | 'none'; mode: 'plain' | 'scroll'; band: number;
};
type ChartViewport = {
  mode: ChartAdaptiveMode;
  grid: EChartsGrid;
  safePlot: ChartSafePlot;
  axes: AxisLayout;
  navigator: CategoryNavigator;
  legend: ResolvedLegendLayout;
  plotAreaRatio: number;
};
```

- [ ] **Step 4: 应用数值轴密度。** regular/compact/micro 分别使用 5/3/2 个 split；micro 可隐藏轴名称和中间刻度文字，但保留比例尺、零线、全部系列与数据标签/焦点详情。

- [ ] **Step 5: 应用图例相对位置。** regular 宽扁图把 scroll legend 放到右侧 gutter；普通比例放到底部；compact 固定单行 scroll；micro 隐藏可视图例但向 `RuntimeChartRenderer` 暴露系列可访问摘要。

- [ ] **Step 6: 导航容量必须使用最终 safePlot。** `buildCategoryNavigator()` 不再接收初始估算 plot；先完成轴和图例预算，再用 `capacity = max(1, floor(categoryAxisLength / minimumCategorySpan))` 计算当前容量。只有 `sourceCategoryCount > capacity` 时加入导航带并进行一次稳定重算，最多两轮，禁止递归振荡；容器放大到容量覆盖全集时删除 slider。

- [ ] **Step 7: 分离并协调导航交互状态。** `RuntimeChartRenderer` 监听系统 navigator 的 `datazoom` 事件，按源索引保存 `startValue/endValue` 和 `focusValue`；`categoryNavigator` 用纯函数 `reconcileCategoryWindow()` 在容量变化时优先保留焦点，其次保留首端、尾端或中心锚点。导航器因放大隐藏时不清空该状态，再次缩小时恢复同一数据邻域；切换类目轴时只改变 slider 方向，不改变源索引窗口。

- [ ] **Step 8: 运行 GREEN。**

Run: `pwsh -NoProfile -Command 'node tools/chartViewport.test.mjs'`

Run: `pwsh -NoProfile -Command 'node --test tools/chartConfig.test.mjs tools/cartesianChartReadability.test.mjs'`

Expected: PASS；240x170 和 100x100 不重叠、不空白，163 类目源数据完整；缩小出现、放大消失、换向正确，当前焦点/首尾/中心窗口稳定，初始与尾端窗口均无轴/标签冲突。

- [ ] **Step 9: 提交。**

Run: `pwsh -NoProfile -Command 'git add -- apps/shared/chartViewport.ts apps/shared/categoryNavigator.ts apps/shared/chartConfig.ts apps/shared/components/RuntimeChartRenderer.vue tools/chartViewport.test.mjs tools/chartConfig.test.mjs tools/cartesianChartReadability.test.mjs'`

Run: `pwsh -NoProfile -Command 'git commit -m "fix: isolate chart axes labels legends and navigator"'`

### 阶段 B 独立严格审查：标签与视口几何

- [ ] **Step 1: 启动与阶段 A 不同的只读审查线程。** 输入 Task 3-4 起止 SHA、几何测试、100x100/200x150/极端比例 option 证据和截图；禁止修改文件。
- [ ] **Step 2: 六维审查必须覆盖。** 需求完整性检查所有源系列和类目可访问；逻辑正确性检查正负条形逐数据位置和两轮 viewport 稳定；边界检查零值、超长中文、长英文、双轴、单类目和导航尾端；代码质量检查策略/预算/坐标职责；测试覆盖检查真实包围盒；实际运行检查截图无重叠、无裁切、无空白。
- [ ] **Step 3: 主线程逐项修复，串行重跑 Task 3-4 命令并复验。** 审查者未明确批准前不得进入 Task 5。

### Task 5: 统一业务布局指标卡、筛选器和图表表面

**Files:**
- Modify: `apps/shared/dashboardThemeRuntime.ts`
- Modify: `apps/admin/src/editor-components/filter/Component.vue`
- Modify: `apps/shared/components/MetricCardRenderer.vue`
- Modify: `apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue`
- Modify: `apps/portal/src/views/portal/PortalDashboardView.vue`
- Modify: `tools/dashboardNonEChartsTokens.test.mjs`
- Modify: `tools/dashboardThemeRuntime.test.mjs`
- Test: `tools/dashboardNonEChartsTokens.test.mjs`

- [ ] **Step 1: 写共享表面失败测试。**

```js
for (const componentKind of ['chart', 'metricCard', 'filter']) {
  const surface = resolveDashboardComponentSurface({
    componentKind,
    themeRuntime: businessRuntime,
    borderStyle: 'solid',
  });
  assert.equal(surface.backgroundColor, 'transparent');
  assert.equal(surface.border, '0px solid transparent');
  assert.equal(surface.boxShadow, 'none');
}
assert.notEqual(
  resolveDashboardComponentSurface({ componentKind: 'metricCard', themeRuntime: commandRuntime }).backgroundColor,
  'transparent',
);
```

- [ ] **Step 2: 运行 RED。**

Run: `pwsh -NoProfile -Command 'node tools/dashboardThemeRuntime.test.mjs'`

Expected: FAIL，metricCard/filter 仍返回组件背景。

- [ ] **Step 3: 扩展共享表面策略。** 业务布局透明集合固定为 `chart/metricCard/filter`；命令大屏继续使用主题组件表面。

- [ ] **Step 4: 删除 filter 根容器重复背景。** `filterTokenStyle.background` 和 `.filter-component` 使用 transparent；`--filter-control-surface` 保留主题控件表面，文字始终使用 `text.primary/text.secondary` 且父级 opacity 为 1。

- [ ] **Step 5: 增加源码与对比度断言。** 禁止 metric/filter 根元素读取 `surface.component` 作为业务外壳；控件必须继续读取 surface、border、focus token。用现有主题值计算主要文字对比度并断言 `>= 4.5`。

- [ ] **Step 6: 运行 GREEN。**

Run: `pwsh -NoProfile -Command 'node --test tools/dashboardThemeRuntime.test.mjs tools/dashboardNonEChartsTokens.test.mjs'`

Expected: PASS；业务布局三类组件外壳透明，命令大屏未被改变，筛选控件仍有清晰局部底色。

- [ ] **Step 7: 提交。**

Run: `pwsh -NoProfile -Command 'git add -- apps/shared/dashboardThemeRuntime.ts apps/admin/src/editor-components/filter/Component.vue apps/shared/components/MetricCardRenderer.vue apps/admin/src/views/dashboard-center/DashboardCanvasRenderer.vue apps/portal/src/views/portal/PortalDashboardView.vue tools/dashboardNonEChartsTokens.test.mjs tools/dashboardThemeRuntime.test.mjs'`

Run: `pwsh -NoProfile -Command 'git commit -m "fix: unify transparent business dashboard surfaces"'`

### Task 6: 完成容器自由缩放、逐帧更新和尺寸预览

**Files:**
- Create: `apps/admin/src/editor-components/canvas/componentResize.ts`
- Create: `tools/dashboardComponentResize.test.mjs`
- Modify: `apps/admin/src/editor-components/canvas/EditorComponent.vue`
- Modify: `apps/admin/src/views/dashboard-center/DashboardEditorView.vue`
- Modify: `apps/admin/src/stores/dashboardEditor.ts`
- Test: `tools/dashboardComponentResize.test.mjs`

- [ ] **Step 1: 写八方向和动态最小尺寸失败测试。**

```js
const baseResizeInput = {
  start: { x: 10, y: 10, sizeX: 20, sizeY: 12 },
  gridSize: 10,
  canvasPixels: { width: 1920, height: 1080 },
  minimumPixels: 100,
};
assert.equal(resolveMinimumComponentUnits({ minimumPixels: 100, gridSize: 10 }), 5);
assert.deepEqual(
  resizeComponentRect({
    ...baseResizeInput,
    direction: 'se', deltaPixels: { x: 80, y: 40 },
  }),
  { x: 10, y: 10, sizeX: 24, sizeY: 14 },
);
const northwest = resizeComponentRect({
  ...baseResizeInput,
  direction: 'nw',
  start: { x: 1, y: 1, sizeX: 5, sizeY: 5 },
  deltaPixels: { x: -120, y: -120 },
});
assert.equal(northwest.x >= 0 && northwest.y >= 0, true);
assert.equal(northwest.sizeX >= 5 && northwest.sizeY >= 5, true);
```

覆盖 n/s/e/w/ne/nw/se/sw、不同 grid、画布右下边界和缩放比例。

- [ ] **Step 2: 运行 RED。**

Run: `pwsh -NoProfile -Command 'node tools/dashboardComponentResize.test.mjs'`

Expected: FAIL，纯 resize 模块不存在。

- [ ] **Step 3: 抽取纯矩形求解器。** `EditorComponent.vue` 不再分别维护八套宽高分支，只调用 `resizeComponentRect()`；最小单位使用 `Math.ceil(100 / (gridSize * 2))`。

- [ ] **Step 4: 用 requestAnimationFrame 合并 move 更新。**

```ts
type ComponentRect = { x: number; y: number; sizeX: number; sizeY: number };
let pendingRect: ComponentRect | null = null;
let resizeFrame = 0;

function scheduleResize(rect: ComponentRect) {
  pendingRect = rect;
  if (resizeFrame) return;
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0;
    if (!pendingRect) return;
    emit('updatePosition', pendingRect);
    pendingRect = null;
  });
}
```

mouseup 时先 flush pending rect，再发送 `transformEnd`；unmount 时取消 animation frame 和 window 监听器。

- [ ] **Step 5: 增加尺寸预览。** 仅 `isResizing` 时在选中框顶部显示逻辑像素 `width x height`，预览使用 `aria-live="polite"`，不遮挡拖拽手柄和图表内容。

- [ ] **Step 6: 建立一次性撤销快照。** `transformStart` 记录起始 rect；move 只更新实时状态；`transformEnd` 仅在 rect 变化时调用一次 `store.recordSnapshot()`，避免每个 mousemove 生成快照。

- [ ] **Step 7: 运行 GREEN 和编辑器静态回归。**

Run: `pwsh -NoProfile -Command 'node tools/dashboardComponentResize.test.mjs'`

Run: `pwsh -NoProfile -Command 'node tools/dashboardEditorChartSizing.test.mjs'`

Run: `pwsh -NoProfile -Command 'node tools/dashboardEditorUsability.test.mjs'`

Expected: PASS；八方向结果稳定，最小为 100 px，一次拖拽只产生一个撤销节点。

- [ ] **Step 8: 提交。**

Run: `pwsh -NoProfile -Command 'git add -- apps/admin/src/editor-components/canvas/componentResize.ts apps/admin/src/editor-components/canvas/EditorComponent.vue apps/admin/src/views/dashboard-center/DashboardEditorView.vue apps/admin/src/stores/dashboardEditor.ts tools/dashboardComponentResize.test.mjs tools/dashboardEditorChartSizing.test.mjs tools/dashboardEditorUsability.test.mjs'`

Run: `pwsh -NoProfile -Command 'git commit -m "feat: complete dashboard component resize interaction"'`

### Task 7: 收敛 resize 渲染责任并验证保存恢复

**Files:**
- Modify: `apps/admin/src/editor-components/chart/Component.vue`
- Modify: `apps/admin/src/editor-components/metricCard/Component.vue`
- Modify: `apps/shared/components/RuntimeChartRenderer.vue`
- Modify: `tools/dashboardResponsivePerformance.test.mjs`
- Modify: `tools/dashboardSaveStability.test.mjs`
- Modify: `tools/dashboardSyncContract.test.mjs`
- Test: `tools/dashboardResponsivePerformance.test.mjs`

- [ ] **Step 1: 写源码责任失败测试。** 断言 chart adapter 不再和 runtime renderer 同时维护相同 plot ResizeObserver；每个拥有者都使用 rAF 去重，并在 unmount disconnect/cancel。

- [ ] **Step 2: 写保存往返失败测试。** 创建 `100x100`、`200x150`、`720x260` 三个组件，序列化 dashboard payload，再走同步/解析恢复，断言 `x/y/sizeX/sizeY` 和 layout 像素尺寸完全一致。

- [ ] **Step 3: 运行 RED。**

Run: `pwsh -NoProfile -Command 'node --test tools/dashboardResponsivePerformance.test.mjs tools/dashboardSaveStability.test.mjs tools/dashboardSyncContract.test.mjs'`

Expected: FAIL，重复观察器或尺寸恢复断言尚未满足。

- [ ] **Step 4: 明确 renderer ownership。** `RuntimeChartRenderer` 唯一测量 ECharts plot；chart adapter 只传 `renderScale/themeRole`。metricCard adapter继续测量自身，因为其 DOM 布局不由 ECharts 管理，但使用相同 rAF 去重工具。

- [ ] **Step 5: 保留 vue-echarts autoresize，仅用一次 option 重算。** ResizeObserver 更新尺寸状态后，computed option 只重算一次；不得通过改变 `renderKey` 重新挂载 canvas。mouseup 后的最终 rect 触发最终 option，200 ms 内进入稳定状态。

- [ ] **Step 6: 保持显式保存语义。** 不新增自动保存；验证 Save 后编辑器重载、预览、发布 bundle 和 portal 均恢复尺寸。未保存时继续由 `store.isDirty` 和现有离开流程处理。

- [ ] **Step 7: 运行 GREEN 和生产构建。**

Run: `pwsh -NoProfile -Command 'node --test tools/dashboardResponsivePerformance.test.mjs tools/dashboardSaveStability.test.mjs tools/dashboardSyncContract.test.mjs'`

Run: `pwsh -NoProfile -Command 'npm --workspace @sanqingqi/admin run lint'`

Run: `pwsh -NoProfile -Command 'npm --workspace @sanqingqi/admin run build'`

Expected: PASS；无类型错误，尺寸往返一致，源码不存在重复 plot measurement 责任。

- [ ] **Step 8: 提交。**

Run: `pwsh -NoProfile -Command 'git add -- apps/admin/src/editor-components/chart/Component.vue apps/admin/src/editor-components/metricCard/Component.vue apps/shared/components/RuntimeChartRenderer.vue tools/dashboardResponsivePerformance.test.mjs tools/dashboardSaveStability.test.mjs tools/dashboardSyncContract.test.mjs'`

Run: `pwsh -NoProfile -Command 'git commit -m "perf: stabilize chart redraw during component resize"'`

### 阶段 C 独立严格审查：表面、交互、性能和持久化

- [ ] **Step 1: 启动新的只读审查线程。** 提供 Task 5-7 起止 SHA、三类组件计算样式、八方向 resize 单测、性能计数、保存恢复证据；禁止修改文件。
- [ ] **Step 2: 六维审查必须覆盖。** 需求完整性检查透明、尺寸预览、自由缩放、保存恢复；逻辑正确性检查 rAF flush 和 snapshot 时机；边界检查锁定组件、画布边缘、缩放中 unmount、不同 grid 和不同 layout mode；代码质量检查观察器 ownership；测试覆盖检查真实鼠标流程；实际运行检查文字对比、闪烁、canvas 空白和 console。
- [ ] **Step 3: 主线程修复所有有效问题并复验。** 只有审查者明确确认问题清单为空后进入最终集成验收。

### Task 8: 真实页面集成验收与视觉证据

**Files:**
- Modify: `tools/dashboardFinalVisualQa.mjs`
- Modify: `tools/dashboardFinalVisualQaGeometry.mjs`
- Modify: `tools/dashboardRealPageVisualQa.test.mjs`
- Test: `tools/dashboardRealPageVisualQa.test.mjs`
- Output: `.tmp/dashboard-adaptive-layout-qa/`（不提交）

- [ ] **Step 1: 扩展真实页面采集合同。** 每个图表记录：外框尺寸、视觉绘图区、adaptive mode、源类目数、当前窗口范围、每系列源数据数、resolved bar geometry、轴/标签/图例/导航包围盒、canvas 非空像素比例、重绘次数和 resize settle 时间。

- [ ] **Step 2: 写失败场景矩阵。** 至少覆盖：

```js
const scenarios = [
  { type: 'bar', size: [720, 320], categories: 6, series: 2 },
  { type: 'bar', size: [200, 150], categories: 21, series: 2 },
  { type: 'combo', size: [200, 150], categories: 163, series: 3 },
  { type: 'horizontalBar', size: [360, 240], categories: 12, series: 1 },
  { type: 'horizontalBar', size: [100, 100], categories: 163, series: 1 },
  { type: 'pie', size: [160, 160], categories: 8, series: 1 },
  { type: 'gaugeFull', size: [160, 160], categories: 1, series: 1 },
];
```

- [ ] **Step 3: 串行启动现有三端服务。** 如果端口已有健康服务则复用，不重复启动；API、Admin、Portal 每次只检查一次健康状态。

Run: `pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/restart-apps.ps1`

Expected: API `http://localhost:3000`、Admin `http://localhost:5173`、Portal `http://localhost:5174` 可访问。

- [ ] **Step 4: 执行真实拖拽。** 在单一浏览器会话中选择图表，分别拖动 east、south-east、north-west 手柄；每次记录起始、过程中间帧和 mouseup 后状态。断言每帧最多一次几何提交，最终稳定时间 `<= 200 ms`，canvas 非空且没有 error/warn。

- [ ] **Step 5: 执行导航和标签取证。** 对 163 类目柱图拖动到尾端，断言源数组未变化、最后源类目可见；对横条图验证短条标签 outside-end、长条标签 inside-end；对缩小组合图验证左右轴、首尾柱、标签和 slider 包围盒不相交。

- [ ] **Step 6: 执行容量驱动导航取证。** 对 21 类目组件依次执行“宽容器 -> 缩小 -> 拖到中段 -> 再缩小 -> 放大到容量覆盖全集 -> 再缩小”，断言 slider 自动出现/消失且窗口保持同一焦点邻域；对 163 类目组件放大到父画布上限，若容量仍不足则 slider 必须继续存在，并验证首端、尾端和中段均可达。把类目轴从 X 切换为 Y，断言导航由左右滑动切换为上下滑动，且导航带与轴标签、图形和数据标签的包围盒均不相交。

- [ ] **Step 7: 执行表面和文字取证。** 业务布局中 chart/metricCard/filter 外壳计算背景为 transparent；metric value/label opacity 为 1；filter control 有局部背景和焦点环；命令大屏表面保持原主题。

- [ ] **Step 8: 保存、刷新、预览和 Portal 往返。** 保存自定义尺寸，刷新编辑器，进入预览和已发布页面；四处 rect 误差不超过 1 逻辑像素，adaptive mode 可因实际 renderScale 不同而变化，但源数据和系列身份不变。当前 slider 窗口属于运行时交互状态，不写入视觉配置，也不得造成保存 payload 抖动。

- [ ] **Step 9: 运行专项和生产验证，严格串行。**

Run: `pwsh -NoProfile -Command 'node tools/chartAdaptiveLayout.test.mjs'`

Run: `pwsh -NoProfile -Command 'node tools/chartViewport.test.mjs'`

Run: `pwsh -NoProfile -Command 'node --test tools/chartConfig.test.mjs tools/cartesianChartReadability.test.mjs tools/chartRuntime2.test.mjs'`

Run: `pwsh -NoProfile -Command 'node --test tools/dashboardComponentResize.test.mjs tools/dashboardResponsivePerformance.test.mjs tools/dashboardSaveStability.test.mjs tools/dashboardNonEChartsTokens.test.mjs'`

Run: `pwsh -NoProfile -Command 'node tools/dashboardRealPageVisualQa.test.mjs'`

Run: `pwsh -NoProfile -Command 'npm run build'`

Run: `pwsh -NoProfile -Command 'npm run lint'`

Expected: 全部 PASS；视觉证据 JSON 中无 overlap、clip、blankCanvas、missingSeries、sourceDataMismatch、resizeTimeout。

- [ ] **Step 10: 检查工作树并提交最终 QA。**

Run: `pwsh -NoProfile -Command 'git status --short'`

Run: `pwsh -NoProfile -Command 'git diff --check'`

Run: `pwsh -NoProfile -Command 'git add -- tools/dashboardFinalVisualQa.mjs tools/dashboardFinalVisualQaGeometry.mjs tools/dashboardRealPageVisualQa.test.mjs'`

Run: `pwsh -NoProfile -Command 'git commit -m "test: verify adaptive dashboard chart layout"'`

### 阶段 D 最终独立严格审查：完整目标

- [ ] **Step 1: 启动全新的最终只读审查线程。** 它不得复用阶段 A/B/C 的结论；输入完整需求合同、最终 diff、全部串行命令输出、各尺寸截图和证据 JSON，明确禁止修改代码。
- [ ] **Step 2: 审查者从六方面逐项给出验证依据。** 需求完整性逐条映射第 2 节；逻辑正确性验证数据存在/窗口可读/全集可访问三层合同；边界覆盖所有场景矩阵；代码质量验证 ownership；测试覆盖验证 RED/GREEN 与真实浏览器；实际运行验证交互、视觉、性能、保存和跨端一致性。
- [ ] **Step 3: 如有任意级别问题，主线程建立修复清单。** 只修复被证据支持的问题，重跑受影响专项和 Task 8 全量命令，再交回同一最终审查线程。
- [ ] **Step 4: 只有最终审查线程书面确认目标完整实现、Critical/Important/Minor 均为空并列出运行证据后，才可合并或推送主分支。**

## 六、最终完成定义

以下条件必须同时满足：

- 柱形间距属性即时生效且保存后恢复；自动柱宽随组件空间变化。
- 横条标签逐数据利用外部空白，不再全系列固定在条形内部。
- 缩小和导航后，轴、首尾图形、标签、图例和 slider 无遮挡。
- 业务布局中的 chart、metricCard、filter 外壳透明，文字和控件仍清晰。
- 八方向缩放、尺寸预览、100x100 最小值、画布边界和一次性撤销快照工作正常。
- regular/compact/micro 三种模式由实际绘图区触发，全部源数据和系列保持完整。
- 导航器由实际容量而非固定类目阈值驱动；X 类目轴左右滑动、Y 类目轴上下滑动，随缩放自动出现/消失并保持焦点或首尾/中心锚点，163 类目首尾和任意中间区间均可访问。
- 保存后的尺寸在编辑器、预览、发布和 Portal 正确恢复。
- 所有专项测试、真实页面 QA、构建和 lint 通过。
- 四个独立审查阶段均给出六维验证依据并确认问题清单为空。
