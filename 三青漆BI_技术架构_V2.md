# 三青漆BI 技术架构文档 V2

> 版本：V2.0  
> 基于实际代码实现编制  
> 最后更新：2026-06-08

---

## 1. 项目结构

```
BI产品测试/
├── apps/
│   ├── backend/                    # NestJS 后端应用
│   │   ├── src/
│   │   │   ├── main.ts             # 应用入口，CORS/全局管道/拦截器/过滤器
│   │   │   ├── app.module.ts       # 根模块（9个功能模块导入）
│   │   │   ├── app.controller.ts   # 根控制器
│   │   │   ├── app.service.ts      # 根服务
│   │   │   ├── config/             # 应用配置
│   │   │   │   └── app.config.ts   # 端口/名称/数据库URL配置
│   │   │   ├── common/             # 公共基础设施
│   │   │   │   ├── decorators/
│   │   │   │   │   └── current-user.decorator.ts  # @CurrentUser 参数装饰器
│   │   │   │   ├── dto/            # 通用DTO（分页/健康检查等）
│   │   │   │   ├── filters/
│   │   │   │   │   └── http-exception.filter.ts   # 全局异常过滤器
│   │   │   │   ├── guards/
│   │   │   │   │   ├── jwt-auth.guard.ts           # JWT认证守卫
│   │   │   │   │   └── admin.guard.ts              # 管理端角色守卫
│   │   │   │   └── interceptors/
│   │   │   │       └── transform.interceptor.ts    # 统一响应拦截器
│   │   │   ├── database/
│   │   │   │   ├── database.module.ts  # TypeORM 数据库模块
│   │   │   │   ├── seed.ts             # 种子数据脚本
│   │   │   │   ├── enums/
│   │   │   │   │   └── common.enums.ts  # 通用枚举（状态/看板状态/数据集状态/同步状态）
│   │   │   │   └── entities/
│   │   │   │       ├── base/            # 基类（AppBaseEntity）
│   │   │   │       ├── org/             # 组织实体（5个）
│   │   │   │       ├── auth/            # 权限实体（4个）
│   │   │   │       ├── data/            # 数据实体（6个）
│   │   │   │       ├── dashboard/       # 看板实体（3个）
│   │   │   │       ├── publish/         # 发布实体（4个）
│   │   │   │       ├── portal/          # 门户实体（3个）
│   │   │   │       └── audit/           # 审计实体（4个）
│   │   │   └── modules/
│   │   │       ├── auth/               # JWT认证模块
│   │   │       ├── org/                # 组织管理模块
│   │   │       ├── permission/         # 权限管理模块
│   │   │       ├── data/               # 数据管理模块
│   │   │       ├── dashboard/          # 看板管理模块
│   │   │       ├── publish/            # 发布管理模块
│   │   │       ├── portal/             # 用户端门户模块
│   │   │       ├── export/             # 导出管理模块
│   │   │       └── audit/              # 审计日志模块
│   │   ├── test/                       # E2E测试
│   │   ├── package.json                # NestJS 11 + TypeORM + Passport + JWT
│   │   └── tsconfig.json
│   ├── admin/                           # Vue3 管理端应用
│   │   ├── src/
│   │   │   ├── main.ts                  # 应用入口
│   │   │   ├── App.vue                  # 根组件
│   │   │   ├── router/
│   │   │   │   └── index.ts             # 23个路由配置
│   │   │   ├── stores/
│   │   │   │   └── auth.ts              # Pinia 认证状态管理
│   │   │   ├── services/                # API服务层（含Mock降级）
│   │   │   │   ├── api.ts               # 通用HTTP请求封装
│   │   │   │   ├── request.ts           # Axios实例配置
│   │   │   │   ├── dashboardCenter.ts   # 看板中心API
│   │   │   │   ├── dataCenter.ts        # 数据中心API
│   │   │   │   ├── permission.ts        # 权限中心API
│   │   │   │   └── audit.ts             # 审计日志API
│   │   │   ├── types/                   # TypeScript类型定义
│   │   │   │   ├── dashboard-center.ts
│   │   │   │   └── data-center.ts
│   │   │   ├── utils/
│   │   │   │   └── request.ts           # Axios拦截器
│   │   │   └── views/                   # 23个页面组件
│   │   │       ├── LoginView.vue
│   │   │       ├── NotFoundView.vue
│   │   │       ├── WorkspaceView.vue
│   │   │       ├── components/
│   │   │       │   └── PageHeader.vue
│   │   │       ├── org/                 # 5个页面
│   │   │       ├── permission/          # 5个页面
│   │   │       ├── data-center/         # 4个页面
│   │   │       ├── dashboard-center/    # 3个页面
│   │   │       ├── publish-center/      # 2个页面
│   │   │       └── audit/               # 2个页面
│   │   ├── package.json                # Vue3 + AntDV 4 + G2 + Pinia
│   │   ├── vite.config.ts              # Vite配置（端口5173，代理/api到3000）
│   │   └── tsconfig.json
│   └── portal/                          # Vue3 用户端应用
│       ├── src/
│       │   ├── main.ts
│       │   ├── App.vue
│       │   ├── router/
│       │   │   └── index.ts             # 5个路由配置
│       │   ├── stores/
│       │   │   └── auth.ts              # 认证状态管理（含HTTP封装）
│       │   └── views/
│       │       ├── LoginView.vue
│       │       └── portal/
│       │           ├── PortalHomeView.vue       # 看板目录
│       │           ├── PortalDashboardView.vue  # 看板详情（G2图表）
│       │           ├── FavoritesView.vue         # 收藏
│       │           └── RecentView.vue            # 最近查看
│       ├── package.json                # Vue3 + AntDV 4 + G2 + Pinia
│       ├── vite.config.ts              # Vite配置（端口5174）
│       └── tsconfig.json
├── packages/
│   └── schemas/                        # 共享类型包
│       └── src/
│           └── index.ts                # CurrentUser/NavMenuItem/DatasetSummary/DashboardSummary
├── docs/                               # 文档目录
├── scripts/                            # 脚本目录
├── package.json                        # Monorepo 根配置
└── .env                                # 环境变量配置
```

---

## 2. 后端模块架构

### 2.1 模块总览

| 模块 | 目录 | Controller路由 | Service职责 | 数据库实体 |
|------|------|---------------|------------|-----------|
| Auth | `modules/auth` | `/api/common/auth` | JWT登录/验证/当前用户/菜单 | UserEntity, DepartmentEntity, RoleEntity, UserRoleRelEntity |
| Org | `modules/org` | `/api/org/*` | 部门/用户/角色/归属关系CRUD | DepartmentEntity, UserEntity, RoleEntity, UserOwnerRelEntity |
| Permission | `modules/permission` | `/api/permission/*` | 权限树/角色授权/看板访问规则/数据规则/字段规则/权限预览 | PermissionEntity, RolePermissionRelEntity, DashboardAccessRuleEntity, DataRuleEntity, FieldRuleEntity, PermissionChangeLogEntity |
| Data | `modules/data` | `/api/data-sources`, `/api/datasets`, `/api/data-sync-tasks` | 数据源/数据集/字段/计算字段/映射/同步任务CRUD | DataSourceEntity, DatasetEntity, DatasetFieldEntity, ComputedFieldEntity, FieldMappingEntity, SyncTaskEntity |
| Dashboard | `modules/dashboard` | `/api/dashboards` | 看板CRUD/配置保存/版本管理/预览数据生成 | DashboardEntity, DashboardVersionEntity, DatasetEntity |
| Publish | `modules/publish` | `/api/publish/*`, `/api/dashboards/:id/publish` | 目录/分类/发布配置/范围规则/发布/下线 | CatalogEntity, CategoryEntity, DashboardPublishEntity, DashboardScopeRuleEntity, DashboardPublishLogEntity |
| Portal | `modules/portal` | `/api/portal/*` | 用户端看板列表/详情/数据/收藏/最近查看 | DashboardEntity, DashboardPublishEntity, DashboardScopeRuleEntity, DashboardVersionEntity, DashboardFavoriteEntity, DashboardRecentEntity, UserEntity, RoleEntity, UserRoleRelEntity |
| Export | `modules/export` | `/api/export/*` | 导出任务创建/记录查询 | DashboardExportRecordEntity |
| Audit | `modules/audit` | `/api/audit/*` | 操作日志/权限变更/发布日志/同步日志查询 | OperationLogEntity, PermissionChangeLogEntity, DashboardPublishLogEntity, DataSyncLogEntity |

### 2.2 Auth模块

- **JWT策略**：基于`@nestjs/passport`的`passport-jwt`策略，从Header提取Bearer Token并验证
- **登录流程**：userCode + password -> bcrypt校验 -> 生成JWT（payload: sub/userId, username/userCode, adminLevel） -> 返回accessToken + userInfo
- **Token配置**：secret可配置（默认`sanqingqi-bi-jwt-secret`），过期时间24小时
- **当前用户**：通过`@CurrentUser()`装饰器从请求中提取JWT payload中的userId
- **菜单接口**：返回7个管理端菜单项（硬编码，非动态权限过滤）

### 2.3 AdminGuard守卫

管理端API的额外保护层，验证`request.user.adminLevel`是否在`['super_admin', 'admin', 'builder']`白名单中。不在白名单中则抛出ForbiddenException。

### 2.4 全局基础设施

- **TransformInterceptor**：统一响应格式为`{ code: number, data: T, message: string }`
- **HttpExceptionFilter**：统一异常响应格式
- **ValidationPipe**：全局DTO参数校验（whitelist + transform）

---

## 3. 前端路由架构

### 3.1 管理端路由（23个路由，全部懒加载）

| 路径 | 名称 | 页面组件 | 标题 |
|------|------|---------|------|
| `/` | - | 重定向到`/workspace` | - |
| `/login` | Login | LoginView | 登录 |
| `/workspace` | Workspace | WorkspaceView | 工作台 |
| `/data-center/data-sources` | DataSources | DataSourcesView | 数据源管理 |
| `/data-center/datasets` | Datasets | DatasetsView | 数据集管理 |
| `/data-center/fields` | Fields | FieldsView | 字段治理 |
| `/data-center/computed-fields` | ComputedFields | ComputedFieldsView | 计算字段 |
| `/dashboard-center/dashboards` | Dashboards | DashboardsView | 看板列表 |
| `/dashboard-center/dashboards/:id/editor` | DashboardEditor | DashboardEditorView | 看板编辑 |
| `/dashboard-center/dashboards/:id/preview` | DashboardPreview | DashboardPreviewView | 看板预览 |
| `/publish-center/dashboards` | PublishDashboards | PublishDashboardsView | 看板发布 |
| `/publish-center/dashboards/:id` | PublishDashboardDetail | PublishDashboardDetailView | 发布详情 |
| `/org/departments` | Departments | DepartmentsView | 部门管理 |
| `/org/users` | OrgUsers | UsersView | 用户管理 |
| `/org/roles` | Roles | RolesView | 角色管理 |
| `/org/user-owner-relations` | UserOwnerRelations | UserOwnerRelationsView | 用户归属关系 |
| `/org/admin-levels` | AdminLevels | AdminLevelsView | 管理员等级 |
| `/permission/functions` | PermissionFunctions | PermissionFunctionsView | 功能权限 |
| `/permission/dashboard-access` | DashboardAccess | DashboardAccessView | 看板访问权限 |
| `/permission/data-rules` | DataRules | DataRulesView | 行级数据权限 |
| `/permission/field-rules` | FieldRules | FieldRulesView | 字段级权限 |
| `/permission/preview` | PermissionPreview | PermissionPreviewView | 权限预览 |
| `/audit/operations` | AuditOperations | AuditOperationsView | 操作日志 |
| `/audit/overview` | AuditOverview | AuditOverviewView | 审计总览 |
| `/:pathMatch(.*)*` | NotFound | NotFoundView | 页面不存在 |

### 3.2 用户端路由（5个路由，全部懒加载）

| 路径 | 名称 | 页面组件 | 标题 |
|------|------|---------|------|
| `/` | - | 重定向到`/dashboards` | - |
| `/login` | Login | LoginView | 登录 |
| `/dashboards` | PortalHome | PortalHomeView | 我的看板 |
| `/dashboards/:id` | PortalDashboard | PortalDashboardView | 看板详情 |
| `/favorites` | Favorites | FavoritesView | 我的收藏 |
| `/recent` | Recent | RecentView | 最近查看 |

### 3.3 路由守卫

- **管理端**：`beforeEach`检查`authStore.isLoggedIn`，未登录重定向到`/login?redirect=xxx`
- **用户端**：`beforeEach`检查`authStore.isLoggedIn`，未登录重定向到`/login`

---

## 4. 数据库表结构

### 4.1 总览

系统共31个Entity，按业务分层为6个逻辑层，遵循`sys_`/`auth_`/`data_`/`bi_`/`pub_`/`user_`/`log_`前缀命名规范。所有实体继承`AppBaseEntity`（含`id`/`createdAt`/`updatedAt`三个公共字段，主键为`bigint`自增）。

### 4.2 组织层（5个表，前缀`sys_`）

| 表名 | 实体 | 关键字段 | 说明 |
|------|------|---------|------|
| `sys_department` | DepartmentEntity | deptCode(UQ), deptName, parentId, deptPath, leaderUserId, sortNo, status | 部门树形结构 |
| `sys_user` | UserEntity | userCode(UQ), username, mobile, email, passwordHash(select:false), deptId, adminLevel, status | 用户账号 |
| `sys_role` | RoleEntity | roleCode(UQ), roleName, roleType, description, status | 角色定义 |
| `sys_user_role_rel` | UserRoleRelEntity | userId, roleId (UQ复合索引) | 用户-角色关联 |
| `sys_user_owner_rel` | UserOwnerRelEntity | userId, ownerType, ownerObjectCode, ownerObjectName, status, effectiveFrom, effectiveTo | 用户归属关系 |

### 4.3 权限层（4个表，前缀`auth_`）

| 表名 | 实体 | 关键字段 | 说明 |
|------|------|---------|------|
| `auth_permission` | PermissionEntity | permissionCode(UQ), permissionName, moduleCode, permissionType, parentId, status | 功能权限定义 |
| `auth_role_permission_rel` | RolePermissionRelEntity | roleId, permissionId (UQ复合索引) | 角色-权限关联 |
| `auth_dashboard_access_rule` | DashboardAccessRuleEntity | dashboardId, subjectType, subjectId, subjectName, status | 看板访问规则 |
| `auth_data_rule` | DataRuleEntity | datasetId, subjectType, subjectId, fieldCode, operator, ruleValue(JSONB), priority | 行级数据规则 |
| `auth_field_rule` | FieldRuleEntity | datasetId, fieldCode, subjectType, subjectId, accessType, maskPattern, status | 字段级权限规则 |

### 4.4 数据层（6个表，前缀`data_`）

| 表名 | 实体 | 关键字段 | 说明 |
|------|------|---------|------|
| `data_source` | DataSourceEntity | sourceCode(UQ), sourceName, sourceType, connectionMode, configJson(JSONB), syncMode, lastSyncAt, status | 数据源 |
| `data_dataset` | DatasetEntity | datasetCode(UQ), datasetName, sourceId, description, status, latestDataAt | 数据集 |
| `data_dataset_field` | DatasetFieldEntity | datasetId, physicalFieldName, businessFieldCode, businessFieldName, fieldType, sourceTableName, isFilterable, isGroupable, isAggregatable, defaultAggType, isHidden, sortNo | 数据集字段 |
| `data_field_mapping` | FieldMappingEntity | datasetId, physicalFieldName, standardFieldCode, standardFieldName, mappingNote | 字段映射 |
| `data_computed_field` | ComputedFieldEntity | datasetId, fieldCode, fieldName, formulaExpr(TEXT), returnType, description, status | 计算字段 |
| `data_sync_task` | SyncTaskEntity | sourceId, datasetId, taskType, triggerType, status, startedAt, endedAt | 同步任务 |

### 4.5 看板层（3个表，前缀`bi_`）

| 表名 | 实体 | 关键字段 | 说明 |
|------|------|---------|------|
| `bi_dashboard` | DashboardEntity | dashboardCode(UQ), dashboardName, description, coverImageUrl, datasetId, status, currentVersionNo, allowExport, allowDetailView | 看板 |
| `bi_dashboard_version` | DashboardVersionEntity | dashboardId, versionNo, versionNote, configJson(JSONB), isCurrent | 看板版本 |
| `bi_dashboard_tag_rel` | DashboardTagRelEntity | dashboardId, tagName | 看板-标签关联 |

### 4.6 发布层（4个表，前缀`pub_`）

| 表名 | 实体 | 关键字段 | 说明 |
|------|------|---------|------|
| `pub_catalog` | CatalogEntity | catalogCode(UQ), catalogName, parentId, sortNo, status | 发布目录 |
| `pub_category` | CategoryEntity | categoryCode(UQ), categoryName, sortNo, status | 发布分类 |
| `pub_dashboard_publish` | DashboardPublishEntity | dashboardId, catalogId, categoryId, publishStatus, publishedAt, isHomeRecommend, sortWeight, allowExport, inheritDataRule, allowCrossDept | 看板发布配置 |
| `pub_dashboard_scope_rule` | DashboardScopeRuleEntity | dashboardId, subjectType, subjectId, subjectName, status | 发布范围规则 |

### 4.7 用户消费层（3个表，前缀`user_`）

| 表名 | 实体 | 关键字段 | 说明 |
|------|------|---------|------|
| `user_dashboard_favorite` | DashboardFavoriteEntity | userId, dashboardId (UQ复合索引) | 用户收藏 |
| `user_dashboard_recent` | DashboardRecentEntity | userId, dashboardId (UQ复合索引), lastViewedAt, lastFilterSnapshot(JSONB), viewCount | 最近查看 |
| `user_dashboard_export_record` | DashboardExportRecordEntity | userId, dashboardId, exportType, exportScope(JSONB), fileName, status | 导出记录 |

### 4.8 审计日志层（4个表，前缀`log_`）

| 表名 | 实体 | 关键字段 | 说明 |
|------|------|---------|------|
| `log_operation` | OperationLogEntity | operatorUserId, moduleCode, actionCode, objectType, objectId, objectName, resultStatus, requestSnapshot(JSONB) | 操作日志 |
| `log_permission_change` | PermissionChangeLogEntity | operatorUserId, changeType, targetType, targetId, beforeSnapshot(JSONB), afterSnapshot(JSONB) | 权限变更日志 |
| `log_dashboard_publish` | DashboardPublishLogEntity | dashboardId, operatorUserId, actionType, beforeSnapshot(JSONB), afterSnapshot(JSONB), resultStatus | 发布日志 |
| `log_data_sync` | DataSyncLogEntity | sourceId, datasetId, taskId, resultStatus, summary | 数据同步日志 |

---

## 5. 安全架构

### 5.1 认证层

```
┌──────────┐     ┌──────────────────┐     ┌──────────────┐
│  客户端   │────>│  JwtAuthGuard     │────>│  AdminGuard   │────>│  Controller  │
│ (Token)  │     │  (全局默认守卫)     │     │  (管理端模块)  │     │              │
└──────────┘     └──────────────────┘     └──────────────┘
                         │                       │
                    验证JWT Token           验证adminLevel
                    + 提取user对象           super_admin/admin/builder
```

### 5.2 防护机制

| 层级 | 机制 | 说明 |
|------|------|------|
| 传输安全 | CORS | 后端通过`app.enableCors()`允许跨域访问 |
| 认证 | JWT | 基于Passport JWT策略，Token有效期24小时 |
| 认证 | 密码加密 | bcrypt，10轮salt |
| 授权 | AdminGuard | 管理端API需要super_admin/admin/builder角色 |
| 授权 | adminLevel | 用户级别的管理端访问标记 |
| 授权 | Role-Permission | 功能权限通过角色-权限关联表控制 |
| 授权 | Scope Rule | 看板可见性通过发布范围规则控制 |
| 输入校验 | ValidationPipe | 全局DTO参数校验，whitelist过滤非法字段 |
| 审计 | 操作日志 | 权限变更操作记录审计日志 |

### 5.3 管理端API安全策略

- 所有管理端API默认受`JwtAuthGuard`保护
- 管理端模块额外应用`AdminGuard`，仅允许adminLevel为`super_admin`、`admin`、`builder`的用户访问
- 公共API（如登录）通过`@SetMetadata('isPublic', true)`标记跳过认证

### 5.4 用户端API安全策略

- 所有用户端API通过`JwtAuthGuard`保护
- 不经过`AdminGuard`，所有登录用户（含user级别）均可访问
- 看板数据可见性通过`DashboardScopeRuleEntity`按角色/部门/用户维度过滤

---

## 6. 关键设计决策

### 6.1 Mock降级策略

前端Service层采用try-catch模式：优先调用后端API，失败时降级使用前端内建Mock数据。覆盖以下模块：

| 模块 | Mock范围 |
|------|---------|
| 数据中心 | 数据源列表、数据集列表、预览数据 |
| 看板中心 | 看板列表、看板预览数据、版本历史 |
| 发布中心 | 目录列表、分类列表、角色/部门/用户选项、发布配置 |
| 用户端 | 看板目录、看板详情数据（后端PortalService提供Mock路径） |
| 审计日志 | 日志列表 |

### 6.2 看板配置存储

看板配置以JSONB格式存储在`bi_dashboard_version.config_json`字段中，包含layout、components、filters、interactions、drilldowns五个顶级结构。版本管理通过versionNo递增和isCurrent标记实现。

### 6.3 种子数据幂等

`seed.ts`脚本通过检查`UserEntity`表中是否存在数据来判断是否已执行，已有数据则跳过，确保重复执行不产生重复数据。

---

## 7. 依赖清单

### 7.1 后端依赖

| 包名 | 用途 |
|------|------|
| @nestjs/core, @nestjs/common, @nestjs/platform-express | NestJS框架 |
| @nestjs/config | 配置管理 |
| @nestjs/jwt | JWT Token生成与验证 |
| @nestjs/passport + passport + passport-jwt | 认证策略 |
| @nestjs/typeorm + typeorm + pg | ORM + PostgreSQL驱动 |
| bcrypt | 密码加密 |
| class-validator + class-transformer | DTO校验 |
| reflect-metadata + rxjs | 框架基础 |

### 7.2 管理端依赖

| 包名 | 用途 |
|------|------|
| vue 3, vue-router 4 | 前端框架+路由 |
| pinia 3 | 状态管理 |
| ant-design-vue 4 | UI组件库 |
| @ant-design/icons-vue | 图标库 |
| @antv/g2 5 | 图表引擎 |
| axios | HTTP请求 |
| dayjs | 日期处理 |
| vite 6 | 构建工具 |

### 7.3 用户端依赖

| 包名 | 用途 |
|------|------|
| vue 3, vue-router 4 | 前端框架+路由 |
| pinia 3 | 状态管理 |
| ant-design-vue 4 | UI组件库 |
| @ant-design/icons-vue | 图标库 |
| @antv/g2 5 | 图表引擎 |
| axios | HTTP请求 |
| dayjs | 日期处理 |
| vite 6 | 构建工具 |
