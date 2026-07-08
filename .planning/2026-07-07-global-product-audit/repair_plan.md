# 三青漆 BI 全局隐患审计与修复计划

审计日期：2026-07-07  
范围：产品文档、后端 NestJS、管理端 Vue、门户端 Vue、共享包、工具脚本。  
结论：当前项目构建和现有单测通过，但不是“全链路已验收通过”状态；主要风险集中在权限/密钥/明文信息、数据资产误删、真实数据链路与 V4 架构不一致、Mock/吞错、验收文档过期。

## 已验证基线

- 编码检查：`npm.cmd run check:encoding` 通过。
- 后端构建：`npm.cmd --workspace @sanqingqi/backend run build` 通过。
- 管理端构建：`npm.cmd --workspace @sanqingqi/admin run build` 通过，有 Vite 大 chunk 警告。
- 门户端构建：`npm.cmd --workspace @sanqingqi/portal run build` 通过，有 Vite 大 chunk 警告。
- 后端单测：`npm.cmd --workspace @sanqingqi/backend run test`，14 suites / 143 tests 通过。
- 前端/共享工具回归：`tools/chartConfig.test.mjs`、`dashboardFilterLinkage.test.mjs`、`dashboardInteractions.test.mjs`、`dashboardChartImport.test.mjs`、`analysisEditorMountRepair.test.mjs` 均通过。

## P0：先修阻断级安全与数据问题

### P0-1 门户数据权限绕过
- 文件：`apps/backend/src/modules/portal/portal.service.ts`、`apps/backend/src/modules/dashboard/dashboard.service.ts`、`apps/backend/src/modules/analysis/analysis.service.ts`
- 问题：门户请求体可传 `simulateUserId`，后续行/字段权限会优先按模拟用户解析。
- 修复：门户层只传当前 token 用户 ID；`simulateUserId` 仅允许管理端预览接口使用，并加权限码。
- 验证：普通用户调用 `POST /api/portal/dashboards/:id/data`，body 带其他用户 `simulateUserId`，结果仍按当前 token 用户过滤。

### P0-2 JWT 默认密钥与测试账号泄露
- 文件：`apps/backend/src/modules/auth/auth.module.ts`、`jwt.strategy.ts`、`apps/backend/src/modules/org/org.service.ts`、`org.controller.ts`
- 问题：`JWT_SECRET` 缺失时回退固定密钥；硬编码测试账号和 `initialPassword/testPassword` 可能在生产暴露。
- 修复：生产启动强制要求强随机 `JWT_SECRET`；内部测试账号接口仅 dev 可用；用户列表和详情永不返回明文/初始密码。
- 验证：不设 `JWT_SECRET` 启动失败；`GET /api/admin/users` 不出现任何 password 字段；生产环境调用内部测试账号接口返回 403/404。

### P0-3 后台接口缺少功能权限码
- 文件：`apps/backend/src/common/guards/admin.guard.ts`、新增/扩展权限 Guard、各 admin controller、`auth.controller.ts`
- 问题：后台只按 `adminLevel` 放行，菜单硬编码，角色权限配置不控制实际 API。
- 修复：实现 `PermissionsGuard` 和 `@RequirePermission()`；组织、权限、数据、看板、发布、审计接口逐个挂权限码；菜单由权限生成。
- 验证：builder token 调 `GET /api/admin/users`、`POST /api/admin/dashboards/:id/publish` 应 403；admin/super_admin 按矩阵通过。

### P0-4 数据源密钥原样返回
- 文件：`apps/backend/src/modules/data/data.service.ts`、`apps/backend/src/database/entities/data/data-source.entity.ts`
- 问题：`configJson` 原样存取，可能把数据库密码返回给低权限后台用户。
- 修复：连接 secret 加密或独立存储；所有列表/详情响应统一脱敏；编辑页保存时保留未变更密码。
- 验证：创建带密码数据源后，`GET /api/admin/data-sources` 和详情中不出现明文 `password`。

### P0-5 删除看板误删数据集
- 文件：`apps/backend/src/modules/dashboard/dashboard.service.ts`
- 问题：删除最后一个引用某数据集的看板后，会删除数据集、字段、映射和计算字段。
- 修复：看板删除只清理看板版本、发布、收藏、最近、导出、日志等看板资产；数据集删除走独立数据中心流程。
- 验证：创建数据集和分析表，创建唯一看板后删除看板，`GET /api/admin/datasets/:id` 和分析表仍存在。

## P0：再修真实数据链路

### P0-6 Seed 与 V4 分析/看板结构不一致
- 文件：`apps/backend/src/database/seed.ts`、必要时 `apps/admin/src/utils/analysisFlow.ts`
- 问题：seed 分析表图表仍在 `chartDefs`，但导入只从 `flowConfig` 提取 chart step；seed 看板配置仍是旧 `datasetId + fields`。
- 修复：优先迁移 seed 为 V4 `flowConfig` chart 节点和 `viewConfig.analysisTableId` 看板组件；如需兼容，单独写 legacy 转换层。
- 验证：初始化后 C24/C25 能看到分析表图表；`POST /api/admin/dashboards/:id/preview` 返回真实 `rows/series/categories`。

### P0-7 图表查询吞错
- 文件：`apps/backend/src/modules/analysis/analysis.service.ts`、`apps/backend/src/modules/dashboard/dashboard.service.ts`、门户/预览前端
- 问题：分析查询失败返回 `{ error, rows: [] }` 但 HTTP 仍是 `code:0`；看板预览 catch 后返回空图。
- 修复：查询失败要抛业务异常，或返回组件级 `error` 且前端显式展示；禁止静默成功。
- 验证：构造错误字段，preview 必须出现明确错误，不能只是空图表成功。

### P0-8 门户 Mock 入口
- 文件：`apps/portal/src/views/portal/PortalHomeView.vue`、`FavoritesView.vue`、`RecentView.vue`
- 问题：接口失败时可点“查看示例数据”，与 V4 禁 Mock 验收冲突。
- 修复：移除 `useMockData` 和按钮，错误页只允许重试/联系管理员。
- 验证：断开后端时不出现示例看板；`rg "Mock data|useMockData|查看示例数据" apps/portal/src` 无业务命中。

## P1：补缺失功能与一致性

1. 导出闭环：`ExportService` 校验 `allowExport`，生成真实文件/下载地址，格式白名单。验证 `allowExport=false` 返回 403。
2. 审计追责：权限/发布/同步/关键 CRUD 传当前用户并写真实日志，移除 `operatorUserId: '0'`。验证 `/api/admin/logs/*` 操作人正确。
3. 发布事务：`savePublishConfig` 用 transaction 包裹 publish、scopeRules、accessRules。验证模拟失败时旧规则回滚。
4. 发布配置生效：定义并实现 `inheritDataRule/allowCrossDept` 在门户、分析、导出中的语义。
5. 字段权限一致：数据中心 `queryDataset/getFullData/previewDataset` 也应用字段隐藏/脱敏，或限制为更高权限。
6. 同步状态：单表失败时任务不能标记 SUCCESS，应支持 FAILED/PARTIAL 并写同步日志。
7. 角色权限保存事务：先校验全部 permissionCode，再事务替换 before/after。
8. 数据源连接必填：移除 `postgres/123456/localhost/sanqingqi_bi` 缺省连接。
9. 表达式安全：计算/分析表达式改 AST 或白名单函数，拒绝 `pg_sleep`、子查询、注释、非白名单函数。
10. 门户 API 基址：`apps/portal/src/stores/auth.ts` 和 `PortalDashboardView.vue` 改用 `VITE_API_BASE` 或统一请求封装。

## P2：最后处理 UI、文档、工程卫生

1. 上传校验：无文件、伪装扩展名返回 400，增加 MIME/内容签名。
2. 参数上限：`ValidationPipe` 加 `forbidNonWhitelisted`；分页 DTO 加 `@Max`；`full-data` clamp pageSize。
3. 收藏/最近撤权过滤：与当前可见看板求交集，撤权或下线后不泄露名称。
4. 生产 CORS 白名单、登录更新 `lastLoginAt`。
5. 统一 ID 类型：共享 schema 的 ID 改为 string 或加序列化层。
6. 清理临时文件：`temp_patch*`、`.tmp-*`、`_backup/_new/_find` 文件归档或移出交付目录。
7. Vue 规范：将原生自闭合 `<div />` 改完整闭合，满足强制标签计数；不改模板结构时优先 CSS 修布局。
8. 文档收口：将旧 `Demo验收报告.md` 标为历史 V1，更新 API 清单、DB 设计、验收标准为 V4 当前事实。
9. 性能：前端大 chunk 分包，优先 ECharts/AntV/编辑器懒加载。

## 推荐实施顺序

### 批次 1：安全封口
修 P0-1 到 P0-4。每次只改一个后端文件或一个小模块，改前读最新文件并更新 `.bak`。  
验证：`nest build`、后端单测、权限绕过 curl、数据源脱敏 curl。

### 批次 2：数据资产保护
修 P0-5。先补失败测试，再改 `deleteDashboard`。  
验证：删除看板后数据集/分析表仍存在；现有 dashboard tests 通过。

### 批次 3：真实数据链路
修 P0-6 到 P0-8。先迁 seed，再修吞错，再清门户 Mock。  
验证：seed 后分析表导入、看板 preview、门户加载、`rg Mock`、portal/admin build。

### 批次 4：功能完整性
修 P1 导出、审计、发布事务、字段权限、同步状态、表达式安全。  
验证：逐端点 curl、Jest 增加对应失败用例、全量后端 test。

### 批次 5：工程与文档
修 P2 和文档。  
验证：编码检查、Vue 标签计数、前端 build、文档接口清单逐端点抽检。

## 强制验证命令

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
```

Vue 文件每次改后额外跑：

```powershell
rg "<div" apps\admin\src\path\file.vue | Measure-Object
rg "</div>" apps\admin\src\path\file.vue | Measure-Object
rg "^(let|const|var) (\w+)" apps\admin\src\path\file.vue
npm.cmd --workspace @sanqingqi/admin run build
```

后端接口每批至少补一个直接 API 验证：登录拿 token，然后 curl 关键接口，确认不是“HTTP 200 但数据没变/错误被吞”。
