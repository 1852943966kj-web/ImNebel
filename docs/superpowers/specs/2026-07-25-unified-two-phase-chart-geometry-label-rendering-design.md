# 第一性原理驱动的三端统一图表几何设计

**状态：** 待书面复核
**日期：** 2026-07-25
**适用范围：** 看板编辑、分析表编辑、门户用户端的共享图表运行时
**核心结论：** 从数据完整性、有限像素、实际渲染事实和三端同结果出发，产品需要一条共享且可验证的几何决策链。`resolveChartGeometry()` 是这条决策链的公开编排入口，不是为了追求“只有一个函数”而存在。

## 1. 背景与结论

横向条形图的黑色数据标签块已经定位为 `series.label.backgroundColor` 错误继承 tooltip 深色背景。删除该映射可以消除黑块，但不能单独保证标签在柱内、柱外和安全带中的可读性。

提交 `4aed6cd5` 尝试在 option 构建阶段预计算 ECharts 柱体和标签几何。真实审查证明该方法不能成立：

- 半透明主题与低 `colorOpacity` 需要按实际合成背景计算，静态颜色解析会失真。
- ECharts 在 `labelLayout` 之后才执行最终换行，预计算高度与实际文字高度可能不同。
- dataZoom 的可见索引和原始数据索引不同，预计算 contract 会绑定错误 datum。
- 极端多系列和长标签下，复制出来的第二套布局算法会与 ECharts 实际柱体布局漂移。

因此本设计不继续修补第二套几何推演，而是采用“共享决策链、两阶段测量”的架构：先规划基础图形，再采集 ECharts 实际布局事实，最后由同一套共享规则产生标签与滚动结果。统一是这些事实推导出的工程结论，不是脱离产品结果的形式约束。

## 2. 第一性原理

### 2.1 信息必须保持真实和完整

- 源类目和每个数据系列必须始终完整。
- 物理空间不足时只能增加导航或滚动，不能切片、抽样、隐藏核心系列或用 tooltip 代替可见核心值。
- dataZoom 只控制可见窗口，不改变原始数据身份。

### 2.2 视觉系统受有限像素约束

- 任意容器都只有有限像素；在 `100x100` 中同时显示多系列、长文字和完整坐标轴可能在数学上不可行。
- 不可行场景必须进入统一定义的紧凑滚动模式，而不是继续缩小文字、叠放标签或把内容画出边界。
- 类目过载继续使用统一 category navigator；当前窗口内的标签宽高过载使用与图表同步的共享滚动内容区。

### 2.3 实际渲染结果是几何事实

- ECharts 实际矩形、raw index、最终文字尺寸和背景像素比提前猜测的矩形更接近事实。
- 事实采集不等于产品决策；测量只回答“实际是什么”，共享求解器回答“应当怎么展示”。
- 如果测量事实和预估冲突，应修正共享决策，不应在 Renderer 或端侧增加补丁分支。

### 2.4 相同业务条件必须产生相同结果

相同的 `ChartSpec + ChartDataResult + ThemeRuntime + Container + RenderedMeasurement` 必须得到相同的几何签名，与调用入口是看板编辑、分析表编辑或门户无关。

### 2.5 统一规则是推导结果，不是函数数量目标

- 容量、柱组、标签、导航和图例可以由多个小型纯求解器分别负责。
- 这些求解器必须消费同一规范化输入，通过同一共享 contract 组合，不能在三端或 Renderer 中各自复制公式。
- 一个巨大的单函数如果内部仍有互相冲突的阈值，也不算统一。
- 多个职责清晰的内部函数如果由同一决策模型编排并产生同一可验证结果，仍然是统一规则。
- 架构是否正确最终由数据完整性、物理可行性、三端结果一致和真实运行证据判断，而不是由“只有几个函数”判断。

### 2.6 后续每次变更都重新走推导过程

1. 先定义不可丢失的信息和用户真正需要完成的任务。
2. 再计算当前容器是否具备同时展示这些信息的物理空间。
3. 能直接展示时优先使用全部可用空间；不能直接展示时才引入统一导航或滚动。
4. 读取实际渲染事实，验证预期几何是否成立，不用已有实现反向证明需求。
5. 从事实中形成共享规则，并验证看板、分析表和门户是否得到同一结果。
6. 如果真实证据推翻当前规则，回到前述假设重新推导；不能因为规则已经写进统一模块就继续维护错误结论。

## 3. 从第一性原理推导出的架构结论

1. `resolveChartGeometry()` 作为公开编排入口，组合容量、柱组、标签、导航和图例等内部纯求解器；内部模块可以拆分，但不能形成竞争性规则。
2. `RuntimeChartRenderer` 保存尺寸、窗口和共享决策链返回的 opaque session state。placement、颜色、容量和滚动仍由共享求解器决定，因为放在 Renderer 会使同一输入随调用路径变化。
3. 测量适配器保持事实型输出，不直接返回 `inside`、`safe`、`compact` 等产品策略，便于用相同事实复算和测试。
4. 标签层按最终坐标、颜色和滚动配置执行，不另写降级逻辑；否则实际展示会偏离已经验证的决策。
5. `chartConfig.ts` 消费共享几何结果，不再建立另一套横条阈值。
6. 看板、分析表和门户页面只传业务输入，不重复计算 `barWidth`、dataZoom、图例、标签或安全带。
7. 新需求先回到信息完整性、空间可行性和同输入同结果进行推导，再决定应修改哪个共享求解器；不能先规定函数形式，也不能直接在端侧补丁。

## 4. 统一数据流

```text
看板编辑 / 分析表编辑 / 门户用户端
              |
              | 仅传 spec、data、theme、container
              v
      RuntimeChartRenderer
              |
              | 调用 buildRuntimeChartOption
              v
       resolveChartGeometry
       (无实测数据的初始决策)
              |
              v
     ECharts 只渲染图形、轴和导航
              |
              v
  chartRenderedMeasurement 只采集事实
              |
              | rawIndex、barRect、plotRect、textMetrics、hostSamples
              v
       resolveChartGeometry
       (同一入口的最终决策)
              |
              v
 ECharts 图形层 + HorizontalBarLabelLayer
       均只执行最终决策
```

两次调用使用同一共享决策模型和同一输出类型，区别仅在第二次输入包含实际测量事实。选择同一公开入口是为了保持调用链和证据一致，而不是把所有内部求解强塞进一个函数。

## 5. 统一合同

### 5.1 输入

```ts
type ChartGeometryInput = {
  chartType: string;
  logicalSize: { width: number; height: number };
  renderScale: number;
  categoryLabels: string[];
  series: Array<{
    id: string;
    values: Array<number | null>;
    formattedValues: string[];
  }>;
  theme: ChartGeometryThemeInput;
  bar: ChartBarGeometryInput;
  axes: ChartAxesGeometryInput;
  interaction: ChartInteractionGeometryInput;
  rendered?: ChartRenderedMeasurement;
  session?: ChartGeometrySessionState;
};
```

### 5.2 测量事实

```ts
type ChartRenderedMeasurement = {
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

测量对象保持事实型，不包含 `placement`、`mode`、`readableColor` 或 `scroll`。这样同一组事实可以被纯求解器重复验证，也不会把端侧状态悄悄变成产品规则。

### 5.3 输出

```ts
type ChartGeometryDecision = {
  signature: string;
  phase: 'initial' | 'final';
  plot: Rect;
  category: CategoryGeometryDecision;
  bars: BarGroupGeometry;
  legend: LegendGeometryDecision;
  navigator: CategoryNavigatorDecision;
  labels: {
    nativeLabelsVisible: boolean;
    items: Array<{
      key: string;
      seriesId: string;
      rawIndex: number;
      text: string;
      placement: 'outside-end' | 'inside-end' | 'safe-rail';
      rect: Rect;
      color: string;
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
  requiresRemeasure: boolean;
  session: ChartGeometrySessionState;
};
```

标签 key 必须使用稳定的 `seriesId + rawIndex`，不得使用 dataZoom 窗口内索引。

## 6. 两阶段决策与收敛

### 6.1 初始阶段

- 决策器根据容器、源数据、字体、类目数量和系列数量输出基础 plot、柱组、navigator 和初始 rail 候选。
- 横向 auto 标签的 ECharts native label 关闭，避免与共享标签层重复。
- ECharts 先渲染柱体、轴、图例和 dataZoom。

### 6.2 测量阶段

共享测量适配器从 ECharts model/zrender 和实际 DOM 中采集：

- `seriesId` 与 `data.getRawIndex(renderIndex)`。
- 实际柱体的变换后矩形。
- 当前 plot 和 dataZoom 窗口。
- 使用统一宋体、实际字号和最终宽度测得的文字尺寸。
- Canvas 实际像素或等价的已合成 RGBA 样本。

测量适配器不判断标签应该放在哪里，也不选择文字颜色。

### 6.3 最终阶段

同一个 `resolveChartGeometry()` 使用测量事实：

1. 条外有完整空间且不与其他 mark/label 相交时选择 `outside-end`。
2. 条内完整可容纳且存在满足 4.5:1 的前景色时选择 `inside-end`。
3. 两者都不可行时选择 `safe-rail`。
4. 若标签 bbox 下的背景样本无法用单一文字色达到 4.5:1，不允许跨混合背景绘制，必须转入 safe rail。
5. 决策器输出最终位置、颜色、rail 尺寸和滚动方向。

### 6.4 有界重测

- 同一个 generation 内，rail 状态只能从关闭转为开启，不能来回切换。
- rail 改变 plot 时，决策器返回 `requiresRemeasure = true`。
- Renderer 只能按该标志重渲染一次并重新采集，不得自行判断是否重试。
- 第二次测量后必须得到 `requiresRemeasure = false`；否则视为合同错误并进入由决策器定义的保守 rail fallback。
- Resize、主题、数据或外框尺寸变化生成新的 generation；dataZoom 变化保留 rail session，避免拖动时 plot 左右跳动。

## 7. 颜色与透明度

### 7.1 实际承载背景

- inside 标签使用其 bbox 下的实际柱体像素样本。
- outside 标签使用实际 plot/surface 合成背景样本。
- safe-rail 使用 rail 的实际合成背景样本。
- rgba、渐变和 `colorOpacity` 必须在测量时反映为最终像素，决策器不再猜测 CSS 颜色合成。

### 7.2 可读性决策

- 决策器从主题正文色、主题反白色、黑色和白色候选中选择最小对比度最高者。
- 普通文字的 bbox 样本最小对比度必须达到 4.5:1。
- 若任何候选都不能在整个 bbox 上达到 4.5:1，标签不能留在该背景，必须改为 safe-rail。
- 常态数据标签背景始终透明，不得使用 tooltip 背景。
- `textBorderWidth = 0`、`textShadowBlur = 0`，不得通过描边或阴影补救。

## 8. 共享标签执行层

新增共享 `HorizontalBarLabelLayer`，只接收 `ChartGeometryDecision.labels`：

- 使用绝对坐标绘制 outside/inside 标签。
- safe-rail 标签在 rail 内按决策器给出的 rect 排列。
- 不读取 ChartSpec、主题或 ECharts model。
- 不调用任何测量函数。
- 不计算对比度、placement、字号、换行或滚动方向。
- 非 rail 区域 `pointer-events: none`；需要滚动的 rail 按决策开启交互。
- 共享的屏幕阅读摘要保留，视觉层本身避免重复朗读。

当前仓库没有 ECharts 图片导出入口，因此本轮不增加导出合成。未来增加导出时，必须复用同一最终标签决策，不得重新实现布局。

## 9. 不可行空间与滚动

### 9.1 类目过载

- 柱状图使用横向 category slider。
- 条形图使用纵向 category slider。
- 源数组不切片，窗口使用 raw index。

### 9.2 当前窗口内标签过载

- 长文本超过 rail 宽度时启用 `scrollX`，保留完整文本。
- 系列和标签总高度超过可用高度时，决策器增大共享内部 content height，并启用 `scrollY`。
- ECharts 图形层和标签层必须位于同一个滚动内容容器中同步移动，不能只滚标签导致失去柱体对应关系。
- 字号不得低于统一最低可读值。

### 9.3 空间利用率

- 没有 safe-rail 需求时不预留 rail，plot 使用全部可用空间。
- rail 开启时宽度受容器比例和最小 plot 宽度共同约束。
- rail 是否开启和尺寸由共享几何决策链统一输出，三端和执行层不重复推导。

## 10. 三端职责

### 看板编辑

- 只传 ChartSpec、数据、主题、外框尺寸和持久化窗口状态。
- 不判断 compact/micro，不计算标签或 rail。

### 分析表编辑

- 使用同一 RuntimeChartRenderer 和同一 ChartSpec 规范化链路。
- 不维护独立预览布局规则。

### 门户用户端

- 使用发布后的同一规范、主题和共享 Renderer。
- 不根据门户模式覆盖标签位置、颜色或容量。

### 共享 RuntimeChartRenderer

- 集中持有尺寸与实际渲染测量，因为它直接拥有共享 ECharts 实例；这些事实随后交回共享决策链，不在 Renderer 内转化为另一套产品规则。
- 保存决策器返回的 opaque session 和 dataZoom 用户状态。
- 执行 `initial -> measure -> final` 流程。
- 不出现 placement、contrast、rail capacity 等策略判断。

## 11. 失败处理

- ECharts 实例未就绪：保留上一稳定决策；首次渲染则请求决策器的无测量 fallback。
- 单个 mark 无法测量：该 datum 进入 safe-rail，不影响其他 datum。
- Canvas 采样失败：把背景标记为 unknown，由决策器选择 safe-rail，不猜测黑白色。
- 测量 generation 过期：丢弃结果，不写入当前状态。
- 两次测量未收敛：使用决策器输出的保守 rail fallback，并记录 QA 诊断；Renderer 不自行增加重试。

## 12. 测试设计

### 12.1 架构边界

- 三端页面必须使用 RuntimeChartRenderer。
- 三端页面不得导入 geometry、viewport、navigator、measurement 或 label layer 内部模块。
- Renderer 源码不得出现 placement、对比度阈值、rail 尺寸或容量公式。
- 测量对象类型不得包含策略字段。
- 标签层不得导入 ChartSpec、主题解析或几何求解模块。

### 12.2 纯决策测试

- 相同输入和测量得到相同 geometry signature。
- 三端相同 fixture 的最终 signature 深度相等。
- raw index 在首窗、尾窗和中间窗保持稳定。
- rail 状态单向收敛且最多一次重测。
- 背景样本无法满足 4.5:1 时必须进入 safe-rail。

### 12.3 真实渲染矩阵

- 所有正式 registry 主题，重点覆盖不透明、rgba、渐变和暗色主题。
- `colorOpacity = 0.1 / 0.5 / 1`。
- 正值、负值、零、null、NaN、混合正负。
- 单系列、多系列、固定/自动柱宽和间距极值。
- `100x100` 多系列长标签、`200x150`、常规尺寸和极端长宽比。
- 21/163 类目，dataZoom 首窗、尾窗和交互拖动。
- resize 序列、主题切换、刷新和发布后门户。
- SVG 结构与 Canvas 像素均验证无黑块、无重影、无越界、完整文字和真实对比度。

### 12.4 默认门禁

黑块与 host 可读性测试必须继续包含在根 `test:chart-geometry`，并由 `npm test` 默认执行。测试使用唯一系统临时目录和最外层 `try/finally`。

## 13. 迁移策略

1. 保留 `e34df9e5` 对 tooltip/label 背景职责分离的修复。
2. 用后续提交移除或替代 `4aed6cd5` 中预计算 ECharts 几何的生产逻辑，不执行 destructive reset。
3. 保留并改写其中有效的默认门禁接入、唯一临时目录和真实主题测试框架。
4. 先建立 single-owner 架构边界 RED，再实现测量合同和最终标签层。
5. 每个阶段继续执行“实现 -> 独立六维只读审查 -> 修复 -> 同线程复验”。

## 14. 验收标准

- 容量、柱组、标签、导航和图例通过同一规范化 contract 组合，产品中不存在相互竞争或端侧复制的几何公式。
- `resolveChartGeometry()` 作为当前公开编排入口；内部求解器保持职责清晰，而不是堆成单一巨型函数。
- Renderer、测量适配器、标签层和三端页面均不存在第二套策略公式。
- 相同输入与测量在三端产生相同最终 geometry signature。
- 黑色标签背景块为 0，tooltip 背景保持主题值。
- 所有实际承载背景上的普通标签对比度不低于 4.5:1。
- safe-rail 与柱体像素交叠为 0。
- `100x100` 等不可行空间通过同步滚动保持完整数据，不重叠、不越界、不降到不可读字号。
- dataZoom 尾窗使用 raw index，标签始终绑定正确 datum 和柱体。
- 21/163 类目源数据完整，容器增大时容量单调不减。
- 看板编辑、分析表编辑和门户没有端侧几何分支。
- 标准测试、构建、lint、真实 Canvas/SVG QA 和独立六维审查全部通过，问题清单为空。

## 15. 非目标

- 本轮不增加图表图片导出功能。
- 本轮不改变非横向 auto 标签的产品语义，除非统一决策器测试证明必须共享修复。
- 本轮不重构图表之外的页面布局或产品 UI 字体。
- 本轮不修复与当前 diff 无因果关系的历史纵向双轴 parity 断言；该问题另立任务。
