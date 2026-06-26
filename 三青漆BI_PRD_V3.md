# 三青漆BI 产品需求文档 V3

> 版本：V3.0
> 基于实际代码实现与真实产品体验编制
> 最后更新：2026-06-24

---

## 1. 产品概述

### 1.1 产品定位

三青漆BI 是一套面向企业内部的看板发布型BI平台。随着企业数字化转型的推进，各业务部门对数据可视化、经营分析看板的需求日益增加。传统开发模式需要每次单独开发前端图表页面，开发周期长、维护成本高。本产品旨在提供一个自助式的看板搭建与消费平台，让报表制作者能够快速搭建数据看板，并精准推送给目标用户消费。

**与第三方全自助分析平台（如九数云）的差异**：三青漆BI 定位轻量化、发布管控优先，不追求全自助数据探索，而是聚焦"制作者搭建 → 管理员发布 → 用户消费"的受控链路。

### 1.2 核心价值

1. **看板搭建自助化**：报表制作者可通过可视化编辑器快速搭建看板，无需开发介入
2. **权限精细化管理**：支持功能权限、看板访问权限、行级数据权限、字段级权限四层权限体系
3. **发布精准化**：可按角色、部门、用户三维度设置看板可见范围
4. **数据消费便捷化**：用户端支持看板目录浏览、收藏、最近查看，图表交互渲染

### 1.3 产品可用性总则

本产品以"**可用的产品**"为基准，不以"能打开的演示"为完成标准。每项功能必须满足：

- **真实数据链路**：真实数据库连接 → 真实SQL执行 → 真实结果返回，形成闭合链路
- **配置驱动渲染**：页面展示由后端配置/数据驱动，不是前端硬编码展示
- **无隐性Mock**：不依赖 mock / fallback / seed / 占位数据作为正常路径
- **可联调验证**：每个功能模块可独立进行前后端联调测试

---

## 2. 用户角色与权限体系

### 2.1 角色定义

| 角色 | 标识 | 说明 | 管理端访问 | 功能范围 |
|------|------|------|-----------|----------|
| 超级管理员 | super_admin | 系统最高权限 | 可访问 | 全部功能权限（13项） |
| 管理员 | admin | 日常管理运维 | 可访问 | 看板管理+数据集管理+用户角色管理（10项） |
| 报表制作者 | builder | 看板搭建与数据准备 | 可访问 | 看板创建编辑+数据集查看（6项） |
| 普通用户 | user | 仅消费看板 | 不可访问 | 仅看板查看+数据集查看（2项） |

### 2.2 种子账号

| 账号 | 密码 | adminLevel | 部门 |
|------|------|-----------|------|
| admin | admin123 | super_admin | 管理中心 |
| manager | manager123 | admin | 管理中心 |
| builder | builder123 | builder | 销售部 |
| user_a | user123 | user | 市场部 |
| user_b | user123 | user | 财务中心 |

### 2.3 权限编码清单（13项）

| 权限编码 | 权限名称 | 模块 |
|---------|---------|------|
| dashboard:view | 查看仪表板 | dashboard |
| dashboard:create | 创建仪表板 | dashboard |
| dashboard:edit | 编辑仪表板 | dashboard |
| dashboard:delete | 删除仪表板 | dashboard |
| dashboard:publish | 发布仪表板 | dashboard |
| dataset:view | 查看数据集 | dataset |
| dataset:create | 创建数据集 | dataset |
| dataset:edit | 编辑数据集 | dataset |
| dataset:delete | 删除数据集 | dataset |
| data-source:manage | 管理数据源 | dataset |
| system:settings | 系统设置 | system |
| user:manage | 用户管理 | system |
| role:manage | 角色管理 | system |

---

## 3. 模块一：平台底座

### 3.1 功能清单

| 功能 | 说明 | 状态 |
|------|------|------|
| 登录 | 基于userCode+password的JWT登录，bcrypt密码校验 | A 正式可用 |
| 获取当前用户 | 解析JWT Token返回用户详细信息 | A 正式可用 |
| 登出 | 无状态登出，前端清除Token | A 正式可用 |
| 管理端菜单 | 返回管理菜单项 | A 正式可用 |
| 管理端路由守卫 | JwtAuthGuard + AdminGuard双层守卫 | A 正式可用 |
| 全局响应拦截 | TransformInterceptor统一封装响应格式 | A 正式可用 |
| 全局异常过滤 | HttpExceptionFilter统一异常处理 | A 正式可用 |

---

## 4. 模块二：组织与账号

### 4.1 功能清单

| 功能 | 说明 | 状态 |
|------|------|------|
| 部门管理 | 部门CRUD，支持树形结构 | A 正式可用 |
| 用户管理 | 用户CRUD，支持搜索+筛选 | A 正式可用 |
| 角色管理 | 角色CRUD，编码唯一约束 | A 正式可用 |
| 用户归属关系 | 用户与业务对象归属关系管理 | A 正式可用 |
| 管理员等级 | adminLevel字段区分管理端级别 | A 正式可用 |

---

## 5. 模块三：权限中心

### 5.1 功能清单

| 功能 | 说明 | 状态 |
|------|------|------|
| 功能权限 | 权限树，角色授权，保存关联 | A 正式可用 |
| 看板访问权限 | 按角色/部门/用户设置访问规则 | A 正式可用 |
| 行级数据权限 | 按数据集+字段+操作符+值设置过滤规则 | A 正式可用 |
| 字段级权限 | 按字段设置可见/脱敏/不可见规则 | A 正式可用 |
| 权限预览 | 查询指定用户全部权限聚合结果 | A 正式可用 |

---

## 6. 模块四：数据中心

### 6.1 功能清单

| 功能 | 说明 | 状态 |
|------|------|------|
| 数据源管理 | 数据源CRUD，连接测试，手动同步 | C 半成品（连接测试/同步为Mock占位） |
| 数据集管理 | 数据集CRUD，关联数据源，数据预览 | C 半成品（数据预览为Mock占位） |
| 字段治理 | 字段业务属性批量配置 | B 演示态 |
| 计算字段 | 基于公式表达式创建虚拟字段 | B 演示态 |
| 字段映射 | 物理字段到标准字段映射管理 | B 演示态 |
| 同步任务 | 数据同步任务记录查询 | B 演示态 |

### 6.2 UAT准入标准

- 数据源连接测试：真实连接目标数据库，返回成功/失败及具体错误信息
- 数据集预览：返回真实数据库查询的前N行数据，非固定占位文案
- 同步任务：触发真实数据同步后，查询同步状态和结果

---

## 7. 模块五：分析中心（新）

### 7.1 产品定位

分析中心是数据加工的统一工作区，位于"数据中心"与"看板中心"之间。用户选择数据集后，通过添加处理步骤对原始数据进行筛选、汇总、计算等操作，最终产出分析结果表和图表定义，供看板中心引用。

**与数据中心的区别**：数据中心管理"原材料"（原始表字段），分析中心加工"半成品/成品"（经步骤管线处理后的结果数据）。

**与看板中心的区别**：分析中心产出"分析结果"（分析表+图表定义），看板中心将结果排版到画布形成"仪表板"。

### 7.2 四区布局

```
+--------------+------------------+--------------+
|  左侧面板     |    中间配置区      |  右侧预览     |
|              |                  |              |
|  数据来源     |   步骤配置面板     |  数据预览     |
|  (选数据集)   |   (筛选/汇总/     |  (实时结果)   |
|              |    计算/图表)     |              |
|  表关联配置   |                  |              |
|              |                  |              |
|  处理步骤列表  |                  |              |
|  (时间线)     |                  |              |
+--------------+------------------+--------------+
|  底部工具栏                                     |
|  [计算字段] [筛选] [数据合并] [分类汇总] [字段设置]  |
|  [条件赋值] [数据转换] [行间计算] [同环比分析]      |
|  [数据清洗] [计算模型]                            |
+------------------------------------------------+
```

### 7.3 步骤管线模型

核心抽象：每个数据处理操作都是一个"步骤"（Step），步骤按顺序组成"处理管线"（Flow）。

步骤结构：
```typescript
interface AnalysisStep {
  stepId: string;
  stepType: StepType;
  config: Record<string, any>;
}
```

11种步骤类型：sourceTable / computedField / filter / dataMerge / groupBy / fieldSetting / conditionAssign / dataTransform / rowCalc / tonghuanbi / dataClean / chart

### 7.4 步骤配置规范

| 步骤类型 | 配置字段 | 说明 |
|---------|---------|------|
| sourceTable | tableName, datasetId | 选择数据集中的具体表 |
| computedField | fieldName, expression | 字段名 + SQL表达式 |
| filter | field, operator, value | 筛选字段 + 操作符 + 值 |
| dataMerge | mergeType, rightTable, onConditions | 合并类型 + 右表 + 连接条件 |
| groupBy | groupFields, aggregations[] | 分组字段 + 聚合配置列表 |
| fieldSetting | fields[] | 选择/重命名/排序字段 |
| chart | chartCode, title, chartType, xField, yFields | 图表编码/标题/类型/维度/指标 |

### 7.5 表关联

表关联在字段计算之前配置，作为SQL FROM/JOIN子句的基础。

关联结构：
```typescript
interface TableRelation {
  relationId: string;
  leftTableName: string;
  rightTableName: string;
  joinType: "INNER" | "LEFT" | "RIGHT" | "FULL";
  cardinality: "1:1" | "1:N" | "N:M";
  conditions: Array<{ leftField: string; rightField: string }>;
}
```

### 7.6 计算字段

表达式格式：使用 `` `字段名` `` 引用字段

支持的运算：
- 算术：+ - * /
- 聚合：SUM / AVG / COUNT / MAX / MIN
- 条件：CASE WHEN

即时验证：后端执行 `SELECT (表达式) AS result FROM (数据表) LIMIT 1`，返回样本值或错误信息。

### 7.7 图表定义

图表是处理管线中的步骤类型，不是独立面板。使用 ECharts 渲染。

```typescript
interface ChartStepConfig {
  chartCode: string;
  title: string;
  chartType: "bar" | "line" | "pie" | "scatter" | "table";
  xField: string[];
  yFields: string[];
  displayFormat?: { unit?: string; decimalPlaces?: number };
}
```

### 7.8 后端执行引擎（当前状态：C 半成品）

| 接口/方法 | 当前问题 | 正式要求 |
|----------|---------|---------|
| getFirstTableName | 从未初始化的configJson.tables读取 | 从真实数据源连接查询可用表列表 |
| buildFlowSQL | 仅处理3/11种步骤类型 | 覆盖全部11种步骤类型 |
| previewAnalysisTable | 表不存在时返回空 | 返回真实查询结果含columns/rows/total/generatedSql |
| validateExpression | 返回"数据集无可用数据表" | 真实执行SELECT表达式LIMIT 1，返回样本值 |

### 7.9 API接口

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/admin/analysis-tables | 分析表列表 |
| POST | /api/admin/analysis-tables | 创建分析表 |
| GET | /api/admin/analysis-tables/:id | 分析表详情 |
| PUT | /api/admin/analysis-tables/:id | 更新分析表 |
| DELETE | /api/admin/analysis-tables/:id | 删除分析表 |
| POST | /api/admin/analysis-tables/:id/preview | 预览数据 |
| GET | /api/admin/analysis-tables/:id/fields | 获取可用字段 |
| POST | /api/admin/analysis-tables/:id/query | 查询数据 |
| POST | /api/admin/analysis-tables/:id/validate-expression | 验证表达式 |
| POST | /api/admin/analysis-tables/:id/chart-definitions | 保存图表定义 |

---

## 8. 模块六：看板中心

| 功能 | 说明 | 状态 |
|------|------|------|
| 看板列表 | 看板CRUD，搜索，状态与版本号 | A 正式可用 |
| 看板编辑器 | 组件面板+画布+属性面板 | B 演示态（字段选择仍为硬编码） |
| 看板预览 | ECharts图表渲染 + 数据表格 | B 演示态（数据非真实查询） |
| 版本管理 | 版本保存和历史查看 | A 正式可用 |

UAT准入标准：
- 字段选择器从真实数据集字段加载
- 预览调用真实数据查询接口
- 图表渲染使用 ECharts

---

## 9. 模块七~九：发布中心 / 审计日志 / 用户端门户

### 9.1 发布中心（全部 A 级）

| 功能 | 说明 |
|------|------|
| 发布列表 | 发布状态查看，发布/下线操作 |
| 发布配置 | 目录/分类/推荐/排序/导出开关 |
| 范围规则 | 按角色/部门/用户三维度设置可见范围 |
| 发布日志 | 发布/下线操作记录 |

### 9.2 审计日志（全部 A 级）

| 功能 | 说明 |
|------|------|
| 操作日志 | 用户操作记录查询 |
| 权限变更日志 | 权限修改历史查询 |
| 发布日志 | 发布/下线记录查询 |
| 数据同步日志 | 同步任务执行记录查询 |

### 9.3 用户端门户

| 功能 | 说明 | 状态 |
|------|------|------|
| 看板目录 | 用户可见的已发布看板列表 | B 演示态（含Mock降级） |
| 看板详情 | ECharts图表渲染 + 数据表格 | B 演示态（数据含fallback） |
| 收藏管理 | 添加/取消收藏 | A 正式可用 |
| 最近查看 | 查看历史 | A 正式可用 |
| 导出 | 导出任务创建 | C 半成品（Mock实现） |

UAT准入标准：Portal接口失败时必须返回明确错误，禁止静默降级为Mock数据。

---

## 10. 编码标准、验证标准与里程碑

### 10.1 CSS变量命名

| 变量 | 值 | 用途 |
|------|-----|------|
| --color-primary | #6366f1 | 主操作按钮、选中态、链接 |
| --color-primary-hover | #5558e6 | 主色悬停 |
| --color-bg-page | #f8f9fa | 页面底色 |
| --color-bg-card | #ffffff | 卡片底色 |
| --color-bg-sidebar | #fafbfc | 侧边栏底色 |
| --color-border | #eef0f2 | 分割线/卡片边框 |
| --color-text | #1a1a2e | 主要文字 |
| --color-text-secondary | #6b7280 | 辅助文字 |
| --radius | 6px | 统一圆角 |

### 10.2 前端编码规范

- Vue文件名：PascalCase（AnalysisTableEditorView.vue）
- Props/Emits 必须显式类型声明，禁止 any
- 模板中文文字保持原样，不做编码转换
- 图表引擎：ECharts 6 + vue-echarts（管理端），ECharts 6 原生API（用户端）
- 禁止新增 @antv/g2 依赖

### 10.3 后端编码规范

- 所有 DTO/Entity/API 响应必须有 interface 定义
- Service 方法参数禁止 any，使用明确 DTO 类型
- API路由格式：/api/admin/<模块>/<资源> 或 /api/portal/<资源>
- 管理端接口需 JwtAuthGuard + AdminGuard
- 用户端接口通过 PortalService 内部完成权限校验

### 10.4 文件编码

- 所有源文件：UTF-8 with BOM
- CSS/JS/Vue 文件中禁止中文乱码

### 10.5 验证标准：功能状态分层

| 级别 | 定义 | 判定标准 |
|------|------|---------|
| A 正式可用 | 真实接口+真实存储+真实权限+可联调 | 主链路闭合，无mock/fallback |
| B 演示态 | 页面存在，依赖mock/fallback/seed | 能看效果，不能用于真实业务 |
| C 半成品 | 页面存在，链路未闭合 | 存在但不可用 |
| D 未开发 | 代码中无有效实现 | 仅存在于文档 |

UAT准入总标准：主链路（数据集→分析表→图表→看板→发布→消费）全部达A级。

### 10.6 里程碑路线图

| 里程碑 | 目标 | 验收标准 |
|--------|------|---------|
| M1 现状审计 | 完成全功能状态矩阵 | 每项标注A/B/C/D |
| M2 整体体验版 | 主链路可走通（不含分析中心） | 管理员发布→用户可见并打开 |
| M3 Demo清退 | 所有Mock/fallback移除 | 主链路不依赖mock |
| M4 数据底座 | 数据中心正式可用 | 连接测试/预览/字段治理达A级 |
| M5 分析中心首版 | 分析中心核心链路打通 | 步骤管线全类型+表关联+计算字段+图表 |
| M6 仪表板首版 | 仪表板编辑器升级 | 图表进画布+页面+图层+预览 |
| M7 UAT | 进入用户体验测试 | 角色化测试+问题清单可控 |

### 10.7 功能状态总览

| 模块 | A级 | B级 | C级 | 总计 |
|------|-----|-----|-----|------|
| 平台底座 | 7 | 0 | 0 | 7 |
| 组织与账号 | 5 | 0 | 0 | 5 |
| 权限中心 | 5 | 0 | 0 | 5 |
| 数据中心 | 0 | 4 | 2 | 6 |
| 分析中心 | 0 | 0 | 1 | 1(含多子功能) |
| 看板中心 | 2 | 2 | 0 | 4 |
| 发布中心 | 4 | 0 | 0 | 4 |
| 审计日志 | 5 | 0 | 0 | 5 |
| 用户端门户 | 2 | 2 | 1 | 5 |
| 合计 | 30 | 8 | 4 | 42+ |

---

## 附录A：技术架构

### A.1 整体架构图

```
+----------+    +----------+
| 管理前端   |    | 用户前端   |
| Vue 3.5   |    | Vue 3.5   |
| :5173      |    | :5174      |
+-----+-----+    +-----+-----+
      |                |
      +-------+--------+
              | HTTP REST API
              v
      +---------------+
      | NestJS 11 后端  |
      | :3000           |
      +-------+--------+
              | TypeORM
              v
      +---------------+
      | PostgreSQL 18  |
      +---------------+
```

### A.2 技术栈

| 层 | 技术 | 版本 |
|----|------|------|
| 前端框架 | Vue | 3.5 |
| 语言 | TypeScript | 5.x |
| 构建 | Vite | 6 |
| UI库 | Ant Design Vue | 4 |
| 图表 | ECharts | 6.1 |
| 图表Vue绑定 | vue-echarts | 8.0 |
| 状态管理 | Pinia | 3 |
| 路由 | Vue Router | 4 |
| 后端框架 | NestJS | 11 |
| ORM | TypeORM | 1.x |
| 数据库 | PostgreSQL | 18 |
| 认证 | Passport + JWT | - |
| 密码加密 | bcrypt | - |
| 参数校验 | class-validator | - |

---

> 文档结束。本PRD以"可用的产品"为基准，不以"能打开的演示"为完成标准。
> 所有标注为 B/C 级的功能必须在对应里程碑节点前达到 A 级。
