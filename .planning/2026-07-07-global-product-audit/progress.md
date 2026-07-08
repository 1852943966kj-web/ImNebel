# 进度日志：全局产品与代码隐患审计

## 会话：2026-07-07

### Phase 1：范围恢复与仓库盘点
- **状态：** complete
- **开始：** 2026-07-07 18:00 Asia/Shanghai
- 已执行：
  - 读取用户提供的 AGENTS.md 指令。
  - 读取 `using-superpowers`、`planning-with-files`、`dispatching-parallel-agents` 技能说明。
  - 检查根目录文件、旧计划文件、`.planning` 目录、Git 状态和仓库文件清单。
  - 创建本次独立审计计划目录。
  - 分派 3 个只读 explorer：产品/PRD、后端、前端。
  - 读取根目录、后端、管理端、门户端 `package.json`，确认构建与测试脚本。
  - 运行编码检查、后端 build、管理端 build、门户端 build、后端单测和 5 个前端/共享工具回归脚本。
  - 收到产品/PRD 子分身审计结论，并核对关键 P0 代码证据：看板删除数据集、seed 旧分析/看板结构、preview 吞错。
  - 抽查鉴权菜单、门户端 API 基址、环境配置与数据源上传/同步链路。
  - 收到后端子分身审计结论，补充门户权限绕过、JWT 默认密钥、测试账号/明文密码、接口权限码缺失、数据源密码泄露等安全 P0。
  - 前端子分身因执行器代理 502 失败，已关闭；主会话本地补查门户硬编码 API、Mock 入口、分析表导入旧结构兼容、门户错误吞吐。
- 创建/修改文件：
  - `.planning/2026-07-07-global-product-audit/task_plan.md`
  - `.planning/2026-07-07-global-product-audit/findings.md`
  - `.planning/2026-07-07-global-product-audit/progress.md`
  - `.planning/2026-07-07-global-product-audit/repair_plan.md`

### Phase 6：综合风险排序与修复计划
- **状态：** complete
- **完成：** 2026-07-07 Asia/Shanghai
- 已执行：
  - 汇总 P0/P1/P2 风险清单。
  - 按“先阻断级 bug、再补缺失功能、最后调 UI/文档/工程卫生”输出实施批次。
  - 补齐每个关键风险的文件定位、修复方向和验证方式。
  - 未修改任何业务代码，仅更新审计计划与报告文件。

## 测试结果
| 测试 | 输入 | 期望 | 实际 | 状态 |
|------|------|------|------|------|
| Git 初始状态 | `git status --short` | 了解是否有未提交变更 | 无输出 | 通过 |
| 编码检查 | `npm.cmd run check:encoding` | Active source files clean | passed | 通过 |
| 后端构建 | `npm.cmd --workspace @sanqingqi/backend run build` | Nest build 无 error | 无 error | 通过 |
| 管理端构建 | `npm.cmd --workspace @sanqingqi/admin run build` | vue-tsc + vite build 无 error | 无 error，有 chunk size 警告 | 通过 |
| 门户端构建 | `npm.cmd --workspace @sanqingqi/portal run build` | vue-tsc + vite build 无 error | 无 error，有 chunk size 警告 | 通过 |
| 后端单测 | `npm.cmd --workspace @sanqingqi/backend run test` | Jest 通过 | 14 suites / 143 tests passed | 通过 |
| 后端 noEmit 类型验证 | `cmd /c npx tsc -p apps/backend/tsconfig.json --noEmit` | TypeScript 通过 | 子分身报告通过 | 通过 |
| 图表配置回归 | `node tools/chartConfig.test.mjs` | 通过 | passed | 通过 |
| 筛选联动回归 | `node tools/dashboardFilterLinkage.test.mjs` | 通过 | passed | 通过 |
| 看板交互回归 | `node tools/dashboardInteractions.test.mjs` | 通过 | passed | 通过 |
| 分析表导入图表回归 | `node tools/dashboardChartImport.test.mjs` | 通过 | passed | 通过 |
| 分析编辑器挂载回归 | `node tools/analysisEditorMountRepair.test.mjs` | 通过 | passed | 通过 |

## 错误日志
| 时间 | 错误 | 尝试 | 解决方案 |
|------|------|------|----------|
| 2026-07-07 18:00 | PowerShell 默认编码读取旧中文计划显示乱码 | 1 | 本次新计划使用 UTF-8 写入；后续中文读取显式使用 UTF-8 |
| 2026-07-07 18:48 | PowerShell 执行策略禁止加载 `npm.ps1` | 1 | 改用 `npm.cmd` 运行同一组 npm 脚本，确认项目构建/测试真实结果 |
| 2026-07-07 19:00 | PowerShell 双引号内正则包含 `['\"]` 导致解析失败 | 1 | 改用单引号包裹 `rg` 正则重新执行 |
| 2026-07-07 19:30 | 前端 explorer 子分身执行器代理 502 | 1 | 关闭失败子分身，本地主会话补齐前端审计 |

## 5 问恢复检查
| 问题 | 回答 |
|------|------|
| 我在哪里？ | Phase 6：综合风险排序与修复计划 |
| 我要去哪里？ | 完成产品文档、后端、前端、共享测试资产审计，并输出修复计划 |
| 目标是什么？ | 找出现有隐患和 BUG，并给出按优先级排序的修复计划 |
| 我学到了什么？ | 见 findings.md |
| 我做了什么？ | 见本文件上方记录 |

## 会话：2026-07-08

### 接手修复：P1-4/P1-5/P1-2 与 P2 参数上限
- **状态：** complete
- **开始：** 2026-07-08 11:09 Asia/Shanghai
- 已执行：
  - 接续 `codex/dashboard-filter-linkage` 工作区，确认前序未提交改动保留，不回退。
  - 完成基线验证：编码检查、后端 build/test、admin/portal build、9 个工具脚本均通过；前端仅 Vite 大 chunk 警告。
  - P1-4 发布配置生效：统一 `inheritDataRule` / `allowCrossDept` 解释，门户、导出、分析行权限链路共享发布访问语义。
  - P1-5 数据中心字段权限一致性：`queryDataset`、`getFullData`、`previewDataset` 复用字段隐藏/脱敏逻辑，并由控制器透传当前用户。
  - P1-2 审计追责：数据源创建/更新/删除/同步、同步日志、组织用户/部门/角色/归属关系 CRUD、发布配置保存、看板删除、导出下载均补真实操作人日志。
  - P2 参数上限推进：`getFullData` 对 `page` 与 `pageSize` 规整，`pageSize` 最大 1000，避免超大 LIMIT 拖垮查询。
  - 新建交接文件 `.planning/2026-07-07-global-product-audit/handoff_remaining_repairs.md`，记录已完成与剩余 P2。
  - P2 上传校验：无文件、伪装扩展名、`.xlsx`/`.xls` 内容签名与解析失败均有 400 级防护。
  - P2 全局请求收紧：`ValidationPipe` 开启 `forbidNonWhitelisted`，分页 DTO 增加 `@Max(100)`。
  - P2 收藏/最近撤权过滤：与当前可见看板求交集，下线或撤权后不泄露看板名称。
  - P2 生产 CORS 与登录审计：生产环境强制非通配 CORS 白名单，登录成功写 `lastLoginAt`。
  - P2 ID 类型统一：共享 schema 与 admin/portal 关键用户、角色、看板 ID 类型改为 string。
  - P2 工程卫生：移除分析编辑器 `_new_*.txt` 与 `*_backup.txt` 临时拼接文件，保留已跟踪 `_find_*.py`，避免误删历史内容。
  - P2 Vue 规范：全量检查 admin/portal 源码无原生自闭合 `<div />` / `<template />`。
  - P2 文档收口：旧 Demo 报告标为历史 V1，API/DB/验收文档补 V4 当前事实。
  - P2 前端分包：Admin/Portal Vite 按实际模块拆出 `vendor`、`antd`、`echarts`、`antv`，空 `antv` chunk 已消除；仍余 Ant Design Vue 全量注册导致的大 chunk 后续优化。
  - 已读取用户提供的长上下文文件并核对本地落地状态；其中 `typeorm`、CORS、ID 类型、portal API、临时产物、V4 文档等项已有本地更新。
- 新增/更新测试：
  - `portal.service.real-data.spec.ts`、`export.service.row-permission.spec.ts`、`analysis.service.spec.ts` 覆盖发布配置跨部门与数据规则继承语义。
  - `data.service.row-permission.spec.ts` 覆盖字段隐藏/脱敏与 `full-data` pageSize clamp。
  - `data.service.sync-status.spec.ts`、`data.service.connection-config.spec.ts`、`org.service.spec.ts`、`publish.service.spec.ts`、`dashboard.service.dataset-validation.spec.ts`、`export.service.row-permission.spec.ts` 覆盖真实操作人日志。
- 阶段验证：
  - `npm.cmd --workspace @sanqingqi/backend run test -- data.service.sync-status.spec.ts data.service.connection-config.spec.ts org.service.spec.ts publish.service.spec.ts dashboard.service.dataset-validation.spec.ts export.service.row-permission.spec.ts` 通过，6 suites / 44 tests。
  - `npm.cmd --workspace @sanqingqi/backend run test -- data.service.row-permission.spec.ts` 通过，6 tests。
  - `npm.cmd --workspace @sanqingqi/backend run build` 通过。
  - `rg "operatorUserId: '0'" apps/backend/src` 无命中。
- 全量强制验证：
  - `npm.cmd run check:encoding` 通过。
  - `npm.cmd --workspace @sanqingqi/backend run build` 通过。
  - `npm.cmd --workspace @sanqingqi/backend run test` 通过，25 suites / 204 tests。
  - `npm.cmd --workspace @sanqingqi/admin run build` 通过，仅 Vite 大 chunk 警告。
  - `npm.cmd --workspace @sanqingqi/portal run build` 通过，仅 Vite 大 chunk 警告。
  - `node tools\\chartConfig.test.mjs`、`dashboardFilterLinkage.test.mjs`、`dashboardInteractions.test.mjs`、`dashboardChartImport.test.mjs`、`analysisEditorMountRepair.test.mjs`、`portalNoMockEntrypoints.test.mjs`、`portalApiBase.test.mjs`、`adminSyncPartial.test.mjs`、`seedV4Config.test.mjs` 均通过。
  - Vue 标签计数通过：本轮涉及的 5 个 Vue 文件 `<div`/`</div>` 与 `<template`/`</template>` 数量平衡。
  - `git diff --check` 无空白错误，仅 CRLF/LF 提示。
- 剩余风险：Ant Design Vue 仍为全量注册，Admin/Portal build 会保留大 chunk 警告；npm audit 漏洞未强制修复。
- 最终验证：2026-07-08 重新运行编码检查、后端 build/test、admin/portal build 与 9 个工具脚本，均通过；后端 Jest 为 29 suites / 219 tests。
- 待执行：提交并推送。
