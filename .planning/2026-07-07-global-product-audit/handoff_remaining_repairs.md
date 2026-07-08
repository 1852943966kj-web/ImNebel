# 三青漆 BI 剩余修复交接

更新时间：2026-07-08 12:15 Asia/Shanghai  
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

## 已通过的阶段验证
- `npm.cmd --workspace @sanqingqi/backend run test -- portal.service.real-data.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- export.service.row-permission.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- dashboard.service.row-permission.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- analysis.service.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- data.service.row-permission.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- data.service.dashboard-integration.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run test -- data.service.sync-status.spec.ts data.service.connection-config.spec.ts org.service.spec.ts publish.service.spec.ts dashboard.service.dataset-validation.spec.ts export.service.row-permission.spec.ts`
- `npm.cmd --workspace @sanqingqi/backend run build`

## 仍待处理 P2
- 上传校验：无文件、伪装扩展名、MIME/内容签名。
- 参数上限：`ValidationPipe` 开启 `forbidNonWhitelisted`，分页 DTO 加 `@Max`。
- 收藏/最近撤权过滤：下线或撤权后不泄露看板名称。
- 生产 CORS 白名单和登录成功更新 `lastLoginAt`。
- 统一 ID 类型：共享 schema 与后端 bigint/string 返回一致。
- 临时文件清理。
- Vue 原生自闭合 `<div />` 改完整闭合。
- 文档收口：旧 Demo 报告标为历史 V1，API/DB/验收标准更新为 V4 当前事实。
- 性能分包：ECharts、AntV、编辑器懒加载。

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

已知：前端 build 可能出现 Vite 大 chunk 警告，不视为失败；性能分包属于后续 P2。
