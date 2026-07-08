# 剩余修复交接文档

交接日期：2026-07-08
当前分支：`codex/dashboard-filter-linkage`
远端仓库：`origin https://github.com/1852943966kj-web/ImNebel.git`
主计划文件：`.planning/2026-07-07-global-product-audit/repair_plan.md`

## 接手方式

另一台电脑接手时建议执行：

```powershell
git clone https://github.com/1852943966kj-web/ImNebel.git
cd ImNebel
git checkout codex/dashboard-filter-linkage
npm install
npm.cmd run check:encoding
npm.cmd --workspace @sanqingqi/backend run build
npm.cmd --workspace @sanqingqi/backend run test
npm.cmd --workspace @sanqingqi/admin run build
npm.cmd --workspace @sanqingqi/portal run build
```

如果分支已经存在本地但不是最新：

```powershell
git fetch origin
git checkout codex/dashboard-filter-linkage
git pull --ff-only
```

## 本轮已修复并准备上传的范围

### P0 / 安全与真实数据链路

- 门户数据权限绕过：门户数据查询不再信任请求体里的 `simulateUserId`。
- JWT 默认密钥：抽出 `jwt-secret` 校验逻辑，生产环境缺少或使用弱默认密钥时阻断。
- 后台接口权限码：新增 `@RequirePermission()`，扩展 `AdminGuard` 权限码校验。
- 测试账号与密码字段：后端增加测试账号接口环境限制与返回字段控制。
- 数据源密钥脱敏：数据源列表/详情/更新链路避免把明文连接密码原样返回。
- 看板删除误删数据集：删除看板只清理看板资产，不删除数据中心数据集。
- Seed V4 结构：初始化分析/看板结构迁移到 V4 `flowConfig` / `analysisTableId` 链路。
- 图表查询吞错：预览/查询失败不再静默返回空图。
- 门户 Mock 入口：移除门户首页、收藏、最近页的示例数据兜底入口。

### 已闭环的 P1 项

- P1-1 导出闭环：格式白名单、`allowExport` 校验、导出记录生成 `fileName/downloadUrl`、新增下载端点。
- P1-3 发布事务：`savePublishConfig` 使用事务包裹发布配置和访问规则。
- P1-7 角色权限保存事务：先校验权限码，再事务替换，并写 before/after 审计日志。
- P1-8 数据源连接必填：PostgreSQL/MySQL 不再回退默认 `postgres/123456/localhost/sanqingqi_bi`。
- P1-9 表达式安全：新增表达式安全白名单工具，拦截危险 SQL token、注释、子查询和非白名单函数。
- P1-10 门户 API 基址：门户请求改为基于 `VITE_API_BASE` 或相对路径。
- P1-6 同步状态：新增 `SyncTaskStatus.PARTIAL`，表级部分失败时前后端显示“部分成功”。
- P1-2 部分审计追责：权限、发布/下线相关日志已经传递当前操作人，`operatorUserId: '0'` 已清空。

## 新增或重点测试资产

- `apps/backend/src/common/guards/admin.guard.spec.ts`
- `apps/backend/src/common/utils/expression-safety.spec.ts`
- `apps/backend/src/modules/analysis/analysis.service.expression-safety.spec.ts`
- `apps/backend/src/modules/auth/auth.controller.spec.ts`
- `apps/backend/src/modules/auth/jwt-secret.spec.ts`
- `apps/backend/src/modules/auth/jwt.strategy.spec.ts`
- `apps/backend/src/modules/data/data.service.connection-config.spec.ts`
- `apps/backend/src/modules/data/data.service.expression-safety.spec.ts`
- `apps/backend/src/modules/data/data.service.sync-status.spec.ts`
- `apps/backend/src/modules/export/export.controller.spec.ts`
- `apps/backend/src/modules/permission/permission.service.role-permissions.spec.ts`
- `tools/adminSyncPartial.test.mjs`
- `tools/portalApiBase.test.mjs`
- `tools/portalNoMockEntrypoints.test.mjs`
- `tools/seedV4Config.test.mjs`

## 本地已验证过的关键命令

历史验证记录见 `progress.md` 和本会话交接摘要。接手后仍必须重新运行，不要依赖历史结果：

```powershell
npm.cmd run check:encoding
npm.cmd --workspace @sanqingqi/backend run build
npm.cmd --workspace @sanqingqi/backend run test
npm.cmd --workspace @sanqingqi/admin run build
npm.cmd --workspace @sanqingqi/portal run build
node tools\chartConfig.test.mjs
node tools\dashboardFilterLinkage.test.mjs
node tools\dashboardInteractions.test.mjs
node tools\dashboardChartImport.test.mjs
node tools\analysisEditorMountRepair.test.mjs
node tools\portalNoMockEntrypoints.test.mjs
node tools\portalApiBase.test.mjs
node tools\adminSyncPartial.test.mjs
node tools\seedV4Config.test.mjs
```

## 剩余未完全闭环的修复

### P1-4 发布配置生效

目标：定义并实现 `inheritDataRule`、`allowCrossDept` 的统一语义，并接入门户、分析和导出。

建议步骤：

1. 先读 `apps/backend/src/modules/publish/publish.service.ts`、`portal.service.ts`、`dashboard.service.ts`、`analysis.service.ts`、`export.service.ts`。
2. 补失败测试：同一看板在不同部门、不同 `inheritDataRule/allowCrossDept` 配置下，门户可见范围、数据行权限和导出权限应一致。
3. 实现统一 helper，避免门户、分析、导出各自解释发布配置。
4. 跑发布、门户、分析、导出相关 Jest 和后端 build。

### P1-5 数据中心字段权限一致性

目标：`queryDataset`、`getFullData`、`previewDataset` 也应用字段隐藏/脱敏，或仅允许高权限角色调用。

建议步骤：

1. 先读 `apps/backend/src/modules/data/data.controller.ts` 和 `data.service.ts`。
2. 检查控制器是否已经传当前用户 ID；未传的先补测试再传入。
3. 复用分析链路已有字段权限/脱敏逻辑，不要复制一套规则。
4. 补测试覆盖隐藏字段不出现在 columns/rows，脱敏字段返回脱敏值。

### P1-2 剩余审计追责

目标：补齐同步、关键 CRUD 的真实操作人日志。

建议优先级：

1. 数据源创建、更新、删除、同步。
2. 数据集预览/同步任务状态变更。
3. 组织用户/部门关键 CRUD。
4. 看板删除、发布配置变化、导出下载。

验收：`rg "operatorUserId: '0'" apps/backend/src` 无命中；关键接口测试能断言日志操作人是当前登录用户。

## 仍待处理的 P2

- 上传校验：无文件、伪装扩展名、MIME/内容签名。
- 参数上限：`ValidationPipe` 开启 `forbidNonWhitelisted`，分页 DTO 加 `@Max`，`full-data` clamp pageSize。
- 收藏/最近撤权过滤：下线或撤权后不泄露看板名称。
- 生产 CORS 白名单和登录成功更新 `lastLoginAt`。
- 统一 ID 类型：共享 schema 与后端 bigint/string 返回一致。
- 临时文件清理：归档或移出 `temp_patch*`、`.tmp-*`、`_backup/_new/_find`。
- Vue 规范：原生自闭合 `<div />` 改成完整闭合；每次改 Vue 后做标签计数和 build。
- 文档收口：旧 `Demo验收报告.md` 标为历史 V1，API/DB/验收标准更新为 V4 当前事实。
- 性能分包：ECharts、AntV、编辑器优先懒加载。

## 账号密码展示特别注意

用户明确要求：账号密码需要在“管理账号”上查看和显示。后续处理 P0-2/P2 安全项时，不要简单删除管理端的账号密码展示能力。

建议语义：

- 普通用户列表和普通详情接口不返回密码、初始密码或测试密码。
- 管理账号页面可以通过受权限控制的接口查看必要的初始/测试密码信息。
- 该能力必须挂高权限码、写审计日志，并避免在门户端或低权限后台角色暴露。
- 如果要调整字段名或接口，必须同步管理端页面和后端测试。

## 修改铁律

- 修改任何文件前先读最新内容。
- 每次只改一个文件或一个小模块，验证通过再继续。
- Vue 文件：改前后统计 `<div` 与 `</div>`、`<template` 与 `</template>`，并跑对应 build。
- 后端文件：补失败测试后再改实现，跑专项 Jest 和 `npm.cmd --workspace @sanqingqi/backend run build`。
- 不要用正则替换 Vue template，不要破坏模板闭合结构。
