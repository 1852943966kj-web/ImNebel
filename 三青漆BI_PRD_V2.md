# 三青漆BI 产品需求文档 V2

> 文档版本：V2.0  
> 基于实际代码实现编制  
> 最后更新：2026-06-08

---

## 1. 项目背景与目标

### 1.1 背景

三青漆BI是一套面向企业内部的数据看板发布型BI平台。随着企业数字化转型的推进，各业务部门对数据可视化、经营分析看板的需求日益增加。传统开发模式需要每次单独开发前端图表页面，开发周期长、维护成本高。本项目旨在提供一个自助式的看板搭建与消费平台，让报表制作者能够快速搭建数据看板，并精准推送给目标用户消费。

### 1.2 目标

- **管理端**：提供看板搭建、数据管理、权限控制、发布管理等后台功能，让管理员和报表制作者能够高效地构建和发布BI看板。
- **用户端**：提供看板目录浏览、看板详情查看（G2图表渲染）、收藏与最近查看等消费功能，让普通用户能够便捷地获取数据洞察。

### 1.3 核心价值

1. **看板搭建自助化**：报表制作者可通过可视化编辑器快速搭建看板，无需开发介入。
2. **权限精细化管控**：支持功能权限、看板访问权限、行级数据权限、字段级权限四层权限体系。
3. **发布精准化**：可按角色、部门、用户三级维度设置看板可见范围。
4. **数据消费便捷化**：用户端支持看板目录浏览、收藏、最近查看，支持G2图表交互。

---

## 2. 用户角色

系统已实现4种角色，通过`adminLevel`字段区分管理端访问权限，通过`role`体系区分功能权限。

| 角色 | 标识 | 说明 | 管理端访问 | 功能范围 |
|------|------|------|-----------|----------|
| 超级管理员 | super_admin | 系统最高权限 | 可访问 | 全部功能权限（13项） |
| 管理员 | admin | 日常管理运维 | 可访问 | 看板管理+数据集管理+用户角色管理（10项） |
| 报表制作者 | builder | 看板搭建与数据准备 | 可访问 | 看板创建编辑+数据集查看（6项） |
| 普通用户 | user | 仅消费看板 | 不可访问 | 仅看板查看+数据集查看（2项） |

**登录账号**（种子数据）：

| 账号 | 密码 | adminLevel | 部门 |
|------|------|-----------|------|
| admin | admin123 | super_admin | 管理中心 |
| manager | manager123 | admin | 管理中心 |
| builder | builder123 | builder | 销售部 |
| user_a | user123 | user | 市场部 |
| user_b | user123 | user | 财务中心 |

---

## 3. 核心功能模块

### 3.1 工作台

- **管理后台首页**：简单的欢迎页面，登录后默认跳转至工作台。
- 路由：`/workspace`

### 3.2 组织与账号

管理企业组织架构和账号体系。

| 功能 | 说明 | API前缀 |
|------|------|---------|
| 部门管理 | 部门CRUD，支持树形结构，编码唯一约束 | `/api/org/departments` |
| 用户管理 | 用户CRUD，支持关键词搜索、部门筛选、状态管理 | `/api/org/users` |
| 角色管理 | 角色CRUD，编码唯一约束，支持描述信息 | `/api/org/roles` |
| 用户归属关系 | 用户与业务对象的归属关系管理（如数据归属），支持有效期 | `/api/org/user-owner-relations` |
| 管理员等级 | 通过用户的`adminLevel`字段展示，区分管理端访问级别 | 无独立API |

**关键实体**：`DepartmentEntity`, `UserEntity`, `RoleEntity`, `UserRoleRelEntity`, `UserOwnerRelEntity`

### 3.3 权限中心

四层权限体系，实现精细化的权限管控。

| 功能 | 说明 | API前缀 |
|------|------|---------|
| 功能权限 | 获取权限树，查看角色已授权限，保存角色-权限关联 | `/api/permission/*` |
| 看板访问权限 | 按角色/部门/用户维度设置看板的访问规则 | `/api/permission/dashboard-access-rules` |
| 行级数据权限 | 按数据集维度设置数据行级过滤规则（主体+字段+操作符+值） | `/api/permission/data-rules` |
| 字段级权限 | 按数据集维度设置字段可见/脱敏/不可见规则 | `/api/permission/field-rules` |
| 权限预览 | 查询指定用户聚合后的所有权限规则 | `/api/permission/preview` |

**关键实体**：`PermissionEntity`, `RolePermissionRelEntity`, `DashboardAccessRuleEntity`, `DataRuleEntity`, `FieldRuleEntity`

**种子权限列表（13项）**：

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

### 3.4 数据中心

数据源、数据集和字段管理。

| 功能 | 说明 | API前缀 |
|------|------|---------|
| 数据源管理 | 数据源CRUD，支持数据库/文件类型，连接测试和手动同步（V1阶段Mock实现） | `/api/data-sources` |
| 数据集管理 | 数据集CRUD，关联数据源，预览数据（V1阶段Mock占位数据） | `/api/datasets` |
| 字段治理 | 数据集字段的业务命名、类型、可筛选/分组/聚合属性配置 | `/api/datasets/:id/fields` |
| 计算字段 | 基于公式表达式创建虚拟字段，支持校验和CRUD | `/api/datasets/:id/computed-fields` |
| 字段映射 | 物理字段到标准字段的映射管理 | `/api/datasets/:id/field-mappings` |
| 同步任务 | 数据同步任务记录查询 | `/api/data-sync-tasks` |

**种子数据源（2个）**：ERP销售数据库（PostgreSQL）、财务月报Excel导入  
**种子数据集（3个）**：销售经营分析数据集、费用月度分析数据集、区域销售数据集

### 3.5 看板中心

看板全生命周期管理。

| 功能 | 说明 | API前缀 |
|------|------|---------|
| 看板列表 | 看板CRUD，支持搜索、复制、删除，显示状态和版本号 | `/api/dashboards` |
| 看板编辑器 | 可视化编辑器，左侧组件面板（柱状图/折线图/饼图/表格），中间画布，右侧属性面板；支持X轴/Y轴/图例维度配置；支持筛选器配置；支持显示格式配置（单位/小数位/前后缀） | `/api/dashboards/:id/config` |
| 看板预览 | 基于G2渲染的看板预览，支持柱状图/折线图/饼图/表格 | `/api/dashboards/:id/preview` |
| 版本管理 | 看板版本保存和版本历史查看 | `/api/dashboards/:id/versions` |

**看板配置JSON结构**：

```typescript
interface DashboardConfig {
  layout: Array<Record>;           // 布局配置
  components: Array<{              // 组件列表
    componentCode: string;
    componentType: 'chart' | 'table';
    chartType: 'bar' | 'line' | 'pie' | 'table';
    title: string;
    datasetId: string;
    fields: { xField: string; yFields: string[]; legendField: string };
    displayFormat: { unit: string; decimalPlaces: number; prefix: string; suffix: string };
    filters: Array<{ fieldCode: string; filterType: string; title: string }>;
  }>;
  filters: Array<Record>;          // 全局筛选器
  interactions: Array<Record>;     // 交互配置
  drilldowns: Array<Record>;       // 下钻配置
}
```

**种子看板（3个）**：

| 看板名称 | 关联数据集 | 组件 |
|---------|-----------|------|
| 销售经营总览 | 销售经营分析数据集 | 折线图(销售趋势) + 表格(销售明细) |
| 费用月度分析看板 | 费用月度分析数据集 | 柱状图(费用月度对比) + 表格(费用明细) |
| 区域销售业绩对比 | 区域销售数据集 | 柱状图(区域销售对比) + 饼图(区域占比) |

### 3.6 发布中心

看板发布配置与范围管控。

| 功能 | 说明 | API前缀 |
|------|------|---------|
| 发布列表 | 查看所有看板的发布状态，支持发布/下线操作 | `/api/dashboards/:id/publish` |
| 发布配置 | 配置目录、分类、首页推荐、排序权重、导出开关、数据规则继承、跨部门开关 | `/api/dashboards/:id/publish` |
| 范围规则 | 按角色/部门/用户三个维度设置看板可见范围 | 同发布配置API |
| 发布日志 | 记录发布/下线操作日志 | 通过审计日志API查询 |

**种子发布配置（3个）**：销售经营总览（经营看板总览目录/销售分析分类）、费用月度分析看板（财务分析中心目录/费用分析分类）、区域销售业绩对比（经营看板总览目录/销售分析分类）

### 3.7 审计日志

四类审计日志的查询与检索。

| 功能 | 说明 | API前缀 |
|------|------|---------|
| 操作日志 | 用户操作记录，支持时间范围/用户/模块/操作类型/状态筛选 | `/api/audit/logs` |
| 权限变更日志 | 权限修改历史记录 | `/api/audit/permission-change-logs` |
| 发布日志 | 看板发布/下线记录 | `/api/audit/publish-logs` |
| 数据同步日志 | 数据同步任务执行记录 | `/api/audit/sync-logs` |

### 3.8 用户端门户

面向普通用户的看板消费端。

| 功能 | 说明 | API前缀 |
|------|------|---------|
| 看板目录 | 展示用户可见的已发布看板列表，支持搜索 | `/api/portal/dashboards` |
| 看板详情 | G2图表渲染（柱状图/折线图/饼图）+ 数据表格，支持筛选器交互 | `/api/portal/dashboards/:id` |
| 看板数据 | 获取看板组件数据（含Mock演示数据降级） | `/api/portal/dashboards/:id/data` |
| 收藏管理 | 添加/取消收藏，收藏列表查询 | `/api/portal/dashboards/:id/favorite` + `/api/portal/favorites` |
| 最近查看 | 自动记录查看历史，最近查看列表查询 | `/api/portal/dashboards/:id/recent-view` + `/api/portal/recent-dashboards` |
| 导出 | 看板导出任务创建 | `/api/portal/dashboards/:id/export` |

---

## 4. 技术架构

### 4.1 整体架构

```
┌─────────────┐    ┌─────────────┐    ┌─────────────┐
│  管理前端     │    │  用户前端     │    │  第三方系统   │
│  Vue3        │    │  Vue3        │    │  (未来扩展)  │
│  :5173       │    │  :5174       │    │             │
└──────┬───────┘    └──────┬───────┘    └──────┬───────┘
       │                   │                   │
       └───────────────────┼───────────────────┘
                           │ HTTP REST API
                           ▼
                   ┌───────────────┐
                   │  NestJS 后端   │
                   │  :3000         │
                   │  9 功能模块    │
                   └───────┬───────┘
                           │ TypeORM
                           ▼
                   ┌───────────────┐
                   │  PostgreSQL 18 │
                   │  31 张表       │
                   └───────────────┘
```

### 4.2 前端技术栈

| 技术 | 说明 |
|------|------|
| Vue 3.5 | 前端框架 |
| TypeScript | 开发语言 |
| Vite 6 | 构建工具 |
| Ant Design Vue 4 | UI组件库 |
| @antv/g2 5 | 图表渲染引擎 |
| Pinia 3 | 状态管理 |
| Vue Router 4 | 路由管理 |
| Axios | HTTP请求库 |

### 4.3 后端技术栈

| 技术 | 说明 |
|------|------|
| NestJS 11 | 后端框架 |
| TypeORM 1.x | ORM框架 |
| PostgreSQL | 数据库 |
| Passport + JWT | 身份认证 |
| bcrypt | 密码加密 |
| class-validator | 参数校验 |

### 4.4 部署架构

| 服务 | 默认端口 | 说明 |
|------|---------|------|
| 后端API | 3000 | NestJS应用服务 |
| 管理前端 | 5173 | Vite开发服务器，代理`/api`到3000 |
| 用户前端 | 5174 | Vite开发服务器，代理`/api`到3000 |

### 4.5 鉴权流程

1. 用户提交登录凭证（userCode + password）
2. 后端验证密码（bcrypt），生成JWT Token（有效期24小时）
3. 前端将Token存入localStorage，后续请求通过Authorization header携带
4. 后端JwtAuthGuard验证Token合法性
5. 管理端接口额外通过AdminGuard校验adminLevel是否为super_admin/admin/builder之一
6. 用户端接口通过PortalService内部完成用户身份解析和权限校验

---

## 5. 种子数据

系统通过`seed.ts`脚本初始化完整种子数据，幂等执行（已有数据则跳过）。

### 5.1 组织数据

| 类型 | 条目 | 明细 |
|------|------|------|
| 部门 | 5个 | 管理中心、销售部、市场部、财务中心、华东区 |
| 用户 | 5个 | admin/manager/builder/user_a/user_b |
| 角色 | 4个 | super_admin/admin/builder/user |
| 用户-角色 | 5条 | 每个用户关联对应角色 |
| 权限 | 13项 | dashboard(5) + dataset(4) + data-source(1) + system(3) |

### 5.2 业务数据

| 类型 | 条目 | 明细 |
|------|------|------|
| 数据源 | 2个 | ERP销售数据库(PostgreSQL)、财务月报Excel导入 |
| 数据集 | 3个 | 销售经营分析、费用月度分析、区域销售 |
| 看板 | 3个 | 销售经营总览、费用月度分析看板、区域销售业绩对比 |
| 看板版本 | 3个 | 每个看板1个初始版本 |
| 目录 | 2个 | 经营看板总览、财务分析中心 |
| 分类 | 2个 | 销售分析、费用分析 |
| 发布配置 | 3个 | 关联目录/分类/范围规则 |
| 范围规则 | 7条 | 按角色维度设置可见范围 |

---

## 6. API路由总览

| 前缀 | 模块 | 说明 |
|------|------|------|
| `POST /api/common/auth/login` | Auth | 登录 |
| `GET /api/common/auth/me` | Auth | 当前用户信息 |
| `POST /api/common/auth/logout` | Auth | 登出 |
| `GET /api/common/auth/menus` | Auth | 管理端菜单 |
| `/api/org/departments` | Org | 部门CRUD |
| `/api/org/users` | Org | 用户CRUD |
| `/api/org/roles` | Org | 角色CRUD |
| `/api/org/user-owner-relations` | Org | 用户归属关系 |
| `/api/permission/*` | Permission | 权限管理 |
| `/api/data-sources` | Data | 数据源管理 |
| `/api/datasets` | Data | 数据集管理 |
| `/api/dashboards` | Dashboard | 看板CRUD |
| `/api/dashboards/:id/config` | Dashboard | 看板配置 |
| `/api/dashboards/:id/versions` | Dashboard | 版本管理 |
| `/api/dashboards/:id/publish` | Publish | 发布配置 |
| `/api/portal/*` | Portal | 用户端看板消费 |
| `/api/audit/*` | Audit | 审计日志 |
| `/api/export/*` | Export | 导出管理 |
