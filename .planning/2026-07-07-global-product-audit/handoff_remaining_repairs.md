# 三青漆 BI 剩余修复交接

更新时间：2026-07-08 12:45 Asia/Shanghai
分支：`codex/dashboard-filter-linkage`

## 本轮已完成

### P1-4 发布配置生效
- 新增统一发布访问 helper，统一解释 `inheritDataRule`、`allowCrossDept`、发布状态、访问规则和导出许可。
- 门户可见性、导出许可、分析行权限继承模式已统一，`inheritDataRule=false` 时分析链路跳过行权限。
- 已补测试覆盖跨部门阻断/放行、导出与门户一致性、`dataRuleMode=skip`。

### P1-5 数据中心字段权限一致性
- `DataController.previewDataset/queryDataset/getFullData` 已透传当前用户。
- `DataService.previewDataset/queryDataset/getFullData` 已应用字段隐藏和脱敏，复用权限服务解析结果。
- `getFullData` 已增加 `page`/`pageSize` clamp，`pageSize` 最大 1000。
- 已补测试覆盖隐藏字段不出现在 rows/fields/columns，脱敏字段返回脱敏值，超大 `pageSize` 不进入 SQL。

### P1-2 审计追责
- 数据源创建、文件创建、更新、删除写 `OperationLogEntity`，控制器透传当前登录用户。
- 数据源同步任务与 `DataSyncLogEntity` 写入 `operatorUserId`，审计查询支持按用户过滤同步日志。
- 组织用户、部门、角色、用户归属关系 CRUD 写真实操作人日志。
- 发布配置保存写 `DashboardPublishLogEntity`，发布/下线保持真实操作人。
- 看板删除写通用操作日志，导出下载写通用操作日志。
- `rg "operatorUserId: '0'" apps/backend/src` 无命中。

### P2 收口
- 上传校验已补：无文件返回 400，文件扩展名与 `.xlsx`/`.xls` 内容签名不匹配时拒绝，解析失败不再吞错保存数据源。
- 参数上限已补：全局 `ValidationPipe` 开启 `forbidNonWhitelisted`，分页 DTO 增加 `@Max(100)`，`full-data` 单独 clamp `pageSize <= 1000`。
- 收藏/最近已补撤权过滤：列表与当前可见看板求交集，下线或撤权后不泄露看板名称。
- 生产 CORS 与登录审计已补：生产环境必须配置非 `*` 的 `CORS_ORIGINS`，登录成功更新 `lastLoginAt`。
- ID 类型已统一推进：共享 schema、admin/portal store 与相关服务/路由参数改为字符串 ID，`deptId/deptName` 兼容 `null`。
- 临时文件已清理：移除已跟踪的 `_new_*.txt` 与 `*_backup.txt` 分析编辑器临时拼接文件，忽略规则补齐；已跟踪 `_find_*.py` 保留不动，避免误删历史内容。
- Vue 原生自闭合检查已通过：`rg '<div\s*/>|<template\s*/>' apps\admin\src apps\portal\src -n` 无命中。
- 文档 V4 收口已推进：旧 Demo 报告标为历史 V1，API/DB/验收文档补 V4 当前事实。
- 前端性能已做基础分包：Vite 按实际模块命中拆出 `vendor`、`antd`、`echarts`、`antv`，空 `antv` chunk 已消失。
- 已读取用户提供的长上下文文件，并核对其中 `typeorm`、CORS、ID 类型、portal API、临时产物、V4 文档等项；本地已有对应更新或已在本轮补齐。

## 已通过的阶段验证
- `npm.cmd --workspace @sanqingqi/backend run test -- portal.service.real-data.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- export.service.row-permission.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- dashboard.service.row-permission.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- analysis.service.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- data.service.row-permission.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- data.service.dashboard-integration.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- data.service.sync-status.spec.ts data.service.connection-config.spec.ts org.service.spec.ts publish.service.spec.ts dashboard.service.dataset-validation.spec.ts export.service.row-permission.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- page-query.dto.spec.ts http.config.spec.ts auth.service.spec.ts data.controller.spec.ts data.service.excel-source.spec.ts portal.service.real-data.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run build`
- `npm.cmd --workspace @sanqingqi/admin run build`
- `npm.cmd --workspace @sanqingqi/portal run build`

## 仍待后续优化
- 前端性能深拆：当前已拆基础 chunk，但 Admin/Portal 仍因 `app.use(Antd)` 全量注册产生约 1.27-1.29MB 的 `antd` chunk；后续建议引入 Ant Design Vue 按需组件注册或自动导入，再评估编辑器级懒加载。
- npm audit：`npm install` 后仍有审计漏洞提示，本轮未执行 `npm audit fix --force`，避免破坏性依赖升级。

## 最终交付前必须跑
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

已知：前端 build 仍可能出现 Vite 大 chunk 警告，不视为失败；剩余性能项集中在 Ant Design Vue 全量注册的按需化。
