# 发现记录：全局产品与代码隐患审计

## 需求
- 全局检查整个产品文件和代码。
- 查找存在的隐患和 BUG。
- 输出修复计划。
- 遵守用户 AGENTS.md：中文沟通；先全局审查；并行审计代码和 PRD；先阻断 bug、再缺失功能、最后 UI；Vue 修改前后必须标签平衡与编译验证。

## 初始仓库观察
- 项目根目录是 monorepo，包含 `apps/backend`、`apps/admin`、`apps/portal`、`apps/shared`、`packages/schemas`、`tools`、`scripts` 和大量中文产品/验收文档。
- 根目录已有旧版 `task_plan.md`、`findings.md`、`progress.md`，属于 2026-06-07 Demo 交付任务，本次不覆盖。
- `.planning/dashboard_editor_2026_06_14` 是历史看板编辑器计划，本次新建独立计划目录。
- Git 工作区当前 `git status --short` 无输出，开始审计时没有可见未提交变更。
- 根目录存在多个临时或历史测试文件，例如 `api_test*.js`、`temp_patch*`、`.tmp-*` 目录、`*_backup.txt` 等，后续需要评估是否污染交付资产。

## 待深入审计资源
- 最新产品文档：`三青漆BI_PRD_V4.md`、`项目指导文档_v4_全面验收标准.md`、`三青漆BI_验收测试清单_V2.md`、`三青漆BI_API接口清单_V2.md`、`三青漆BI_数据库设计_V2.md`。
- 后端入口：`apps/backend/src/app.module.ts`、`apps/backend/src/main.ts`、各模块 controller/service/dto/entity。
- 管理端入口：`apps/admin/src/main.ts`、`apps/admin/src/App.vue`、`apps/admin/src/router/index.ts`、各业务 view 和 editor-components。
- 门户端入口：`apps/portal/src/main.ts`、`apps/portal/src/App.vue`、`apps/portal/src/router/index.ts`、各 portal view。
- 共享与测试：`apps/shared`、`packages/schemas`、`tools/*.test.mjs`、`scripts/*.mjs`。

## 审计发现
- 验证命令初步结果：`npm.cmd run check:encoding` 通过；`npm.cmd --workspace @sanqingqi/backend run build` 通过；`npm.cmd --workspace @sanqingqi/admin run build` 通过；`npm.cmd --workspace @sanqingqi/portal run build` 通过。
- 后端单测通过：`npm.cmd --workspace @sanqingqi/backend run test`，14 个 test suite、143 个用例通过。
- 前端/共享工具回归通过：`node tools/chartConfig.test.mjs`、`node tools/dashboardFilterLinkage.test.mjs`、`node tools/dashboardInteractions.test.mjs`、`node tools/dashboardChartImport.test.mjs`、`node tools/analysisEditorMountRepair.test.mjs` 均通过。
- 两个前端 build 都出现 Vite chunk size 警告，管理端最大 chunk 约 1.6MB，门户端最大 chunk 约 1.5MB；这不是阻断错误，但属于性能/首屏加载风险。
- 简单标签计数发现 `apps/admin/src/editor-components/canvas/EditorComponent.vue` 存在自闭合原生 `<div />`，会导致用户指定的 `rg "<div"` 与 `rg "</div>"` 强制计数规则不平衡；Vite/Vue 编译实际通过，因此归为“规范/维护风险”，不是当前编译阻断。
- 运行 `rg` 发现门户端 `PortalHomeView.vue`、`FavoritesView.vue`、`RecentView.vue` 仍存在 `useMockData()` 和“查看示例数据”按钮，需要确认是否允许交付环境保留示例兜底。
- 根目录和 `apps/admin/src/views/analysis` 存在历史临时文件/备份文件，如 `temp_patch*`、`.tmp-*`、`_style_backup.txt`、`_script_backup.txt`、`_new_*`、`_find_*.py`，需要在交付前决定清理或归档。
- 产品/PRD 子分身结论：当前仓库更像 V4 架构改造中途态，不应继续引用旧 `Demo验收报告.md` 作为当前通过依据。
- P0：`apps/backend/src/modules/dashboard/dashboard.service.ts` 的 `deleteDashboard` 在删除最后一个引用该数据集的看板后，会删除 `fieldMapping/computedField/datasetField/dataset`，与“看板引用数据集”的产品边界冲突，存在误删数据资产风险。
- P0：`apps/backend/src/database/seed.ts` 的分析表 seed 仍把图表放在 `chartDefs`，`flowConfig` 只有 filter/group；但前端 `apps/admin/src/utils/analysisFlow.ts`、图表属性面板主要从 `flowConfig` 提取 chart step，初始化后分析表导入图表可能无可选图表。
- P0：`apps/backend/src/database/seed.ts` 的看板版本配置仍使用旧结构 `datasetId + fields`，而 `DashboardService.previewDashboard` 只对 `component.viewConfig.analysisTableId + xField/yFields/tableFields` 做真实查询，种子看板可能预览为空。
- P0：`DashboardService.previewDashboard` 对图表查询异常只记录 `warn`，仍返回空 `series/categories`，会掩盖字段错误、SQL 错误或权限错误。
- P1：`/api/common/auth/menus` 仍是静态菜单 TODO，没有按角色/权限过滤；权限中心配置不会影响菜单可见性。
- P1：`apps/portal/src/stores/auth.ts` 和 `PortalDashboardView.vue` 的导出请求硬编码 `http://localhost:3000`，不像管理端那样读取 `VITE_API_BASE`，部署到非本机或反代路径会接口失效。
- P1：`.env.example` 默认 `DB_SYNCHRONIZE=true` 且后端在未配置 `JWT_SECRET` 时回落到固定 secret；适合 Demo，不适合 UAT/正式。
- P1：API 清单/验收标准仍有旧接口命名或旧看板编辑逻辑，与当前 controller 和 V4 架构边界不一致，需要修订或加兼容别名。
- P2：`apps/admin/src/services/api.ts` 暂未发现业务引用，管理端主要使用 `utils/request.ts`；保留死封装会增加维护混乱。
- 后端子分身验证：`cmd /c npx tsc -p apps/backend/tsconfig.json --noEmit` 通过。
- P0：门户 `getPortalDashboardData` 将请求体原样传入 `DashboardService.previewDashboard`，而 `AnalysisService.applyRowPermissionWhere` 优先读取 `simulateUserId`；普通门户用户可在 body 中传其他用户 ID，绕过行/字段权限视角。
- P0：JWT 模块和策略在 `JWT_SECRET` 缺失时回退到固定 `sanqingqi-bi-jwt-secret`，生产漏配即可伪造 token。
- P0：`OrgService` 会自动/手动创建硬编码内部测试账号，用户列表还可能返回 `initialPassword/testPassword`；生产环境存在明文密码泄露和测试账号残留风险。
- P0：`AdminGuard` 只按 `adminLevel` 放行，未按角色权限码控制接口；`builder` 等后台等级可直接调用组织、权限、发布、审计等高危 API。
- P0：`DataSourceEntity.configJson` 原样保存并由数据源列表/详情返回，数据库 host/user/password 等连接密钥未加密也未脱敏。
- P1：导出接口只检查看板可见性，不校验 `allowExport`，且只写导出记录，不生成真实文件/下载地址。
- P1：发布配置保存未使用事务，先保存 publish 再删除/重建规则；中途失败可能导致发布配置和访问范围不一致。
- P1：`inheritDataRule/allowCrossDept` 能保存但门户可见范围、行权限解析、导出校验未统一执行，发布页配置可能形同虚设。
- P1：字段权限仅在分析查询链路应用，数据中心 `queryDataset/getFullData/previewDataset` 仍可能绕过隐藏/脱敏。
- P1：单表同步失败被 catch 后，整体同步任务仍可能标记 SUCCESS，数据缺失会被误报为成功。
- P1：保存角色权限先 delete 再 save，未事务且未先校验全部权限码，非法输入可能清空或部分更新权限。
- P1：数据源连接在缺参时使用 `postgres/123456/localhost/sanqingqi_bi` 默认值，漏配会误连本地弱口令库。
- P1：计算/分析表达式采用弱黑名单，未用 AST 或白名单函数约束，可能带来 SQL 探测、慢查询或表达式越权风险。
- P2：上传接口未显式处理 `file` 为空，也只按扩展名过滤，缺少 MIME/内容签名校验。
- P2：全局 `ValidationPipe` 未开启 `forbidNonWhitelisted`，分页参数缺少最大值，`full-data` 可能被超大 pageSize 拖垮。
- P2：收藏/最近列表未与当前可见看板重新求交集，下线或撤权后仍可能泄露看板名称/编码。
- P2：生产 CORS 未配置 origin 白名单；登录成功未更新 `lastLoginAt`；共享 schema ID 类型是 number 而后端 bigint 实际返回 string。

## 风险分级口径
- P0 阻断：构建失败、页面白屏、核心 API 不可用、数据无法保存、权限绕过或数据泄漏。
- P1 严重：核心功能与 PRD/验收标准不一致、边界条件导致错误数据、关键测试缺失。
- P2 一般：体验问题、文档过期、临时文件污染、代码重复或维护风险。

## 资源
- 本次计划：`.planning/2026-07-07-global-product-audit/task_plan.md`
- 验证入口：根目录 `package.json`、`apps/backend/package.json`、`apps/admin/package.json`、`apps/portal/package.json`
