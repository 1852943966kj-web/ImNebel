# 三青漆BI API接口清单 V2

> **V4 收口说明（2026-07-08）**：本文文件名仍为 V2，但以下约定按当前 V4 事实覆盖全文旧描述：所有业务 ID 通过 API 按字符串返回；后台接口需 `JwtAuthGuard + AdminGuard + @RequirePermission()`；全局 `ValidationPipe` 开启 `whitelist` 与 `forbidNonWhitelisted`；分页 `pageSize` 最大 100，`full-data` 最大 1000；生产环境必须配置 `CORS_ORIGINS` 白名单；上传数据源校验扩展名与内容签名；普通用户列表/详情不返回密码字段；导出接口需要登录、校验格式白名单与发布配置 `allowExport`。
>
> **发布语义**：门户列表、详情、数据查询、分析查询、导出统一使用发布配置解释 `inheritDataRule` 与 `allowCrossDept`。下线或撤权后的看板不得出现在门户列表、收藏列表、最近查看或导出链路。

## 文档信息

| 项目 | 内容 |
|------|------|
| 文档版本 | V2.0 |
| 更新日期 | 2026-06-08 |
| 接口前缀 | 管理端: `/api/admin/` | 用户端: `/api/portal/` | 公共: `/api/common/` |

## 通用约定

### 统一响应格式
```json
{
  "code": 0,
  "message": "success",
  "data": {},
  "requestId": "xxx"
}
```

### 分页请求参数
```
?pageNo=1&pageSize=20&keyword=  # pageSize 最大 100
```

### 分页响应格式
```json
{
  "list": [],
  "total": 0,
  "pageNo": 1,
  "pageSize": 20
}
```

### 鉴权方式
- Header: `Authorization: Bearer <token>`
- 公开接口: 无需鉴权
- 需登录: 需携带有效JWT Token (使用 `JwtAuthGuard`)
- 需管理员: 需登录且具有管理员权限，并满足接口权限码 (使用 `JwtAuthGuard` + `AdminGuard` + `@RequirePermission()`)
- 后端 bigint 主键对外按字符串处理，前端和共享 schema 不应把业务 ID 转成 number。

---

## 1. 认证模块 (Auth)

### 1.1 用户登录

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/common/auth/login` |
| 认证 | 公开 |
| 功能 | 使用用户名和密码登录，获取JWT Token |

**请求参数 (Body JSON):**
```json
{
  "username": "string",
  "password": "string"
}
```

**响应格式:**
```json
{
  "accessToken": "string"
}
```

### 1.2 获取当前用户信息

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/common/auth/me` |
| 认证 | 需登录 |
| 功能 | 获取当前登录用户信息 |

### 1.3 退出登录

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/common/auth/logout` |
| 认证 | 公开 |
| 功能 | 客户端丢弃Token，服务端为无状态退出 |

**响应:**
```json
{
  "message": "退出成功"
}
```

### 1.4 获取菜单树

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/common/auth/menus` |
| 认证 | 需登录 |
| 功能 | 获取后台管理端侧边栏菜单列表 |

**响应格式:**
```json
[
  { "key": "dashboard", "label": "工作台" },
  { "key": "org", "label": "组织与账号" },
  { "key": "permission", "label": "权限中心" },
  { "key": "data", "label": "数据中心" },
  { "key": "bi-dashboard", "label": "看板中心" },
  { "key": "publish", "label": "发布中心" },
  { "key": "audit", "label": "审计日志" }
]
```

---

## 2. 组织与账号模块 (Org)

> 所有接口需登录且管理员权限。

### 2.1 用户管理

#### 2.1.1 用户列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/users` |
| 认证 | 需管理员 |
| 功能 | 分页查询用户列表 |

**请求参数 (Query):**
- `pageNo` (number, optional) - 页码，默认1
- `pageSize` (number, optional) - 每页条数，默认20
- `keyword` (string, optional) - 搜索关键字

#### 2.1.2 创建用户

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/users` |
| 认证 | 需管理员 |
| 功能 | 创建新用户 |

#### 2.1.3 更新用户

| 项目 | 内容 |
|------|------|
| 方法 | PUT |
| 路径 | `/api/admin/users/:id` |
| 认证 | 需管理员 |
| 功能 | 更新用户信息 |

#### 2.1.4 禁用用户

| 项目 | 内容 |
|------|------|
| 方法 | PATCH |
| 路径 | `/api/admin/users/:id/disable` |
| 认证 | 需管理员 |
| 功能 | 禁用指定用户 |

### 2.2 部门管理

#### 2.2.1 部门列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/departments` |
| 认证 | 需管理员 |
| 功能 | 分页查询部门列表 |

**请求参数 (Query):**
- `pageNo` (number, optional)
- `pageSize` (number, optional)
- `keyword` (string, optional)

#### 2.2.2 部门树

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/departments/tree` |
| 认证 | 需管理员 |
| 功能 | 获取部门树形结构 |

#### 2.2.3 创建部门

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/departments` |
| 认证 | 需管理员 |
| 功能 | 创建新部门 |

#### 2.2.4 更新部门

| 项目 | 内容 |
|------|------|
| 方法 | PUT |
| 路径 | `/api/admin/departments/:id` |
| 认证 | 需管理员 |
| 功能 | 更新部门信息 |

#### 2.2.5 禁用部门

| 项目 | 内容 |
|------|------|
| 方法 | PATCH |
| 路径 | `/api/admin/departments/:id/disable` |
| 认证 | 需管理员 |
| 功能 | 禁用指定部门 |

### 2.3 角色管理

#### 2.3.1 角色列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/roles` |
| 认证 | 需管理员 |
| 功能 | 获取所有角色列表 |

#### 2.3.2 创建角色

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/roles` |
| 认证 | 需管理员 |
| 功能 | 创建新角色 |

#### 2.3.3 更新角色

| 项目 | 内容 |
|------|------|
| 方法 | PUT |
| 路径 | `/api/admin/roles/:id` |
| 认证 | 需管理员 |
| 功能 | 更新角色信息 |

#### 2.3.4 禁用角色

| 项目 | 内容 |
|------|------|
| 方法 | PATCH |
| 路径 | `/api/admin/roles/:id/disable` |
| 认证 | 需管理员 |
| 功能 | 禁用指定角色 |

### 2.4 用户业主关系

#### 2.4.1 用户业主关系列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/user-owner-relations` |
| 认证 | 需管理员 |
| 功能 | 获取所有用户业主关系列表 |

#### 2.4.2 创建用户业主关系

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/user-owner-relations` |
| 认证 | 需管理员 |
| 功能 | 创建用户与业主对象的关联关系 |

#### 2.4.3 删除用户业主关系

| 项目 | 内容 |
|------|------|
| 方法 | DELETE |
| 路径 | `/api/admin/user-owner-relations/:id` |
| 认证 | 需管理员 |
| 功能 | 删除指定的用户业主关系 |

---

## 3. 权限中心模块 (Permission)

> 所有接口需登录且管理员权限。

### 3.1 权限管理

#### 3.1.1 权限树

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/permissions/tree` |
| 认证 | 需管理员 |
| 功能 | 获取权限树形结构 |

#### 3.1.2 获取角色权限

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/roles/:roleId/permissions` |
| 认证 | 需管理员 |
| 功能 | 获取指定角色已分配的权限列表 |

#### 3.1.3 保存角色权限

| 项目 | 内容 |
|------|------|
| 方法 | PUT |
| 路径 | `/api/admin/roles/:roleId/permissions` |
| 认证 | 需管理员 |
| 功能 | 为角色分配/更新权限 |

### 3.2 看板访问规则

#### 3.2.1 看板访问规则列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/dashboard-access-rules` |
| 认证 | 需管理员 |
| 功能 | 获取看板访问规则列表，可按dashboardId筛选 |

**请求参数 (Query):**
- `dashboardId` (string, optional) - 看板ID筛选

#### 3.2.2 按看板获取访问规则

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/dashboards/:dashboardId/access-rules` |
| 认证 | 需管理员 |
| 功能 | 获取指定看板的访问规则 |

#### 3.2.3 创建看板访问规则

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/dashboards/:dashboardId/access-rules` |
| 认证 | 需管理员 |
| 功能 | 为看板创建访问权限规则 |

#### 3.2.4 删除看板访问规则

| 项目 | 内容 |
|------|------|
| 方法 | DELETE |
| 路径 | `/api/admin/dashboard-access-rules/:id` |
| 认证 | 需管理员 |
| 功能 | 删除指定的看板访问规则 |

### 3.3 数据规则

#### 3.3.1 数据规则列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/data-rules` |
| 认证 | 需管理员 |
| 功能 | 获取数据行级权限规则列表，可按datasetId筛选 |

**请求参数 (Query):**
- `datasetId` (string, optional)

#### 3.3.2 按数据集获取数据规则

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/datasets/:datasetId/data-rules` |
| 认证 | 需管理员 |
| 功能 | 获取指定数据集的数据规则 |

#### 3.3.3 创建数据规则

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/datasets/:datasetId/data-rules` |
| 认证 | 需管理员 |
| 功能 | 为数据集创建行级数据权限规则 |

### 3.4 字段规则

#### 3.4.1 字段规则列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/field-rules` |
| 认证 | 需管理员 |
| 功能 | 获取字段级权限规则列表，可按datasetId筛选 |

**请求参数 (Query):**
- `datasetId` (string, optional)

#### 3.4.2 创建字段规则

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/datasets/:datasetId/field-rules` |
| 认证 | 需管理员 |
| 功能 | 为数据集创建字段级权限规则 |

#### 3.4.3 删除字段规则

| 项目 | 内容 |
|------|------|
| 方法 | DELETE |
| 路径 | `/api/admin/field-rules/:id` |
| 认证 | 需管理员 |
| 功能 | 删除指定的字段规则 |

### 3.5 权限预览

#### 3.5.1 权限预览

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/permission-preview` |
| 认证 | 需管理员 |
| 功能 | 预览指定用户/角色在某个数据集上的权限效果 |

---

## 4. 数据中心模块 (Data)

> 所有接口需登录且管理员权限。

### 4.1 数据源管理

#### 4.1.1 数据源列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/data-sources` |
| 认证 | 需管理员 |
| 功能 | 分页查询数据源列表 |

**请求参数 (Query):**
- `pageNo` (number, optional)
- `pageSize` (number, optional)
- `keyword` (string, optional)

#### 4.1.2 数据源详情

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/data-sources/:id` |
| 认证 | 需管理员 |
| 功能 | 获取单个数据源详细信息 |

#### 4.1.3 创建数据源

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/data-sources` |
| 认证 | 需管理员 |
| 功能 | 创建新的数据源 |

#### 4.1.4 更新数据源

| 项目 | 内容 |
|------|------|
| 方法 | PUT |
| 路径 | `/api/admin/data-sources/:id` |
| 认证 | 需管理员 |
| 功能 | 更新数据源配置信息 |

#### 4.1.5 禁用数据源

| 项目 | 内容 |
|------|------|
| 方法 | PATCH |
| 路径 | `/api/admin/data-sources/:id/disable` |
| 认证 | 需管理员 |
| 功能 | 禁用指定数据源 |

#### 4.1.6 测试连接

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/data-sources/test-connection` |
| 认证 | 需管理员 |
| 功能 | 测试数据源连接是否正常 |

#### 4.1.7 同步数据源

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/data-sources/:id/sync` |
| 认证 | 需管理员 |
| 功能 | 触发数据源同步，拉取最新表结构 |

### 4.2 数据集管理

#### 4.2.1 数据集列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/datasets` |
| 认证 | 需管理员 |
| 功能 | 分页查询数据集列表 |

**请求参数 (Query):**
- `pageNo` (number, optional)
- `pageSize` (number, optional)
- `keyword` (string, optional)

#### 4.2.2 数据集详情

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/datasets/:id` |
| 认证 | 需管理员 |
| 功能 | 获取单个数据集详细信息 |

#### 4.2.3 创建数据集

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/datasets` |
| 认证 | 需管理员 |
| 功能 | 创建新的数据集 |

#### 4.2.4 更新数据集

| 项目 | 内容 |
|------|------|
| 方法 | PUT |
| 路径 | `/api/admin/datasets/:id` |
| 认证 | 需管理员 |
| 功能 | 更新数据集信息 |

#### 4.2.5 禁用数据集

| 项目 | 内容 |
|------|------|
| 方法 | PATCH |
| 路径 | `/api/admin/datasets/:id/disable` |
| 认证 | 需管理员 |
| 功能 | 禁用指定数据集 |

#### 4.2.6 数据预览

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/datasets/:id/preview` |
| 认证 | 需管理员 |
| 功能 | 预览数据集中的数据内容 |

### 4.3 数据集字段管理

#### 4.3.1 获取字段列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/datasets/:datasetId/fields` |
| 认证 | 需管理员 |
| 功能 | 获取数据集的字段定义列表 |

#### 4.3.2 更新字段配置

| 项目 | 内容 |
|------|------|
| 方法 | PUT |
| 路径 | `/api/admin/datasets/:datasetId/fields` |
| 认证 | 需管理员 |
| 功能 | 批量更新数据集的字段配置（业务名称、可过滤、可聚合等） |

### 4.4 字段映射管理

#### 4.4.1 获取字段映射

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/datasets/:datasetId/field-mappings` |
| 认证 | 需管理员 |
| 功能 | 获取数据集的物理字段与标准字段映射关系 |

#### 4.4.2 更新字段映射

| 项目 | 内容 |
|------|------|
| 方法 | PUT |
| 路径 | `/api/admin/datasets/:datasetId/field-mappings` |
| 认证 | 需管理员 |
| 功能 | 更新数据集的字段映射关系 |

### 4.5 计算字段管理

#### 4.5.1 获取计算字段列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/datasets/:datasetId/computed-fields` |
| 认证 | 需管理员 |
| 功能 | 获取数据集中定义的计算字段列表 |

#### 4.5.2 创建计算字段

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/datasets/:datasetId/computed-fields` |
| 认证 | 需管理员 |
| 功能 | 在数据集中创建新的计算字段 |

#### 4.5.3 更新计算字段

| 项目 | 内容 |
|------|------|
| 方法 | PUT |
| 路径 | `/api/admin/computed-fields/:id` |
| 认证 | 需管理员 |
| 功能 | 更新计算字段的表达式和配置 |

#### 4.5.4 验证计算字段

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/datasets/:datasetId/computed-fields/validate` |
| 认证 | 需管理员 |
| 功能 | 验证计算字段表达式是否正确 |

#### 4.5.5 删除计算字段

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/computed-fields/:id/delete` |
| 认证 | 需管理员 |
| 功能 | 删除指定的计算字段 |

### 4.6 同步任务管理

#### 4.6.1 同步任务列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/data-sync-tasks` |
| 认证 | 需管理员 |
| 功能 | 获取所有数据同步任务列表 |

#### 4.6.2 同步任务详情

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/data-sync-tasks/:id` |
| 认证 | 需管理员 |
| 功能 | 获取单个同步任务的详细信息 |

---

## 5. 看板中心模块 (Dashboard)

> 所有接口需登录且管理员权限。

### 5.1 看板管理

#### 5.1.1 看板列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/dashboards` |
| 认证 | 需管理员 |
| 功能 | 分页查询看板列表 |

**请求参数 (Query):**
- `pageNo` (number, optional)
- `pageSize` (number, optional)
- `keyword` (string, optional)

#### 5.1.2 看板详情

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/dashboards/:id` |
| 认证 | 需管理员 |
| 功能 | 获取单个看板的详细信息 |

#### 5.1.3 创建看板

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/dashboards` |
| 认证 | 需管理员 |
| 功能 | 创建新的BI看板 |

#### 5.1.4 更新看板

| 项目 | 内容 |
|------|------|
| 方法 | PUT |
| 路径 | `/api/admin/dashboards/:id` |
| 认证 | 需管理员 |
| 功能 | 更新看板基本信息 |

### 5.2 看板配置

#### 5.2.1 获取看板配置

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/dashboards/:id/config` |
| 认证 | 需管理员 |
| 功能 | 获取看板的图表布局和配置（JSON结构） |

#### 5.2.2 保存看板配置

| 项目 | 内容 |
|------|------|
| 方法 | PUT |
| 路径 | `/api/admin/dashboards/:id/config` |
| 认证 | 需管理员 |
| 功能 | 保存看板的图表布局和配置 |

### 5.3 看板预览

#### 5.3.1 预览看板

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/dashboards/:id/preview` |
| 认证 | 需管理员 |
| 功能 | 预览看板的数据渲染效果 |

### 5.4 版本管理

#### 5.4.1 获取版本列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/dashboards/:id/versions` |
| 认证 | 需管理员 |
| 功能 | 获取看板的历史版本列表 |

#### 5.4.2 保存版本

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/dashboards/:id/versions` |
| 认证 | 需管理员 |
| 功能 | 保存当前看板配置为一个新版本 |

---

## 6. 发布中心模块 (Publish)

> 所有接口需登录且管理员权限。

### 6.1 目录管理

#### 6.1.1 获取目录列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/publish/catalogs` |
| 认证 | 需管理员 |
| 功能 | 获取发布目录列表（用于看板归类） |

### 6.2 分类管理

#### 6.2.1 获取分类列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/publish/categories` |
| 认证 | 需管理员 |
| 功能 | 获取发布分类列表（用于看板归类） |

### 6.3 发布配置

#### 6.3.1 获取发布配置

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/dashboards/:id/publish-config` |
| 认证 | 需管理员 |
| 功能 | 获取看板的发布配置信息（目录、分类、权限等） |

#### 6.3.2 保存发布配置

| 项目 | 内容 |
|------|------|
| 方法 | PUT |
| 路径 | `/api/admin/dashboards/:id/publish-config` |
| 认证 | 需管理员 |
| 功能 | 保存看板的发布配置 |

### 6.4 发布与下架

#### 6.4.1 发布看板

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/dashboards/:id/publish` |
| 认证 | 需管理员 |
| 功能 | 将看板发布到用户端门户 |

#### 6.4.2 下架看板

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/admin/dashboards/:id/offline` |
| 认证 | 需管理员 |
| 功能 | 将已发布的看板从用户端下架 |

---

## 7. 用户端门户模块 (Portal)

> 所有接口需登录（普通用户权限）。

### 7.1 看板浏览

#### 7.1.1 门户看板列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/portal/dashboards` |
| 认证 | 需登录 |
| 功能 | 获取当前用户有权限访问的门户看板列表 |

#### 7.1.2 门户看板详情

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/portal/dashboards/:id` |
| 认证 | 需登录 |
| 功能 | 获取当前用户可访问的看板详细信息 |

#### 7.1.3 获取看板数据

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/portal/dashboards/:id/data` |
| 认证 | 需登录 |
| 功能 | 获取看板渲染所需的数据（可携带筛选条件） |

**请求参数 (Body JSON, optional):**
```json
{
  "key": "value"
}
```

### 7.2 收藏管理

#### 7.2.1 收藏/取消收藏

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/portal/dashboards/:id/favorite` |
| 认证 | 需登录 |
| 功能 | 切换看板的收藏状态（已收藏则取消，未收藏则添加） |

#### 7.2.2 收藏列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/portal/favorites` |
| 认证 | 需登录 |
| 功能 | 获取当前用户的收藏看板列表 |

### 7.3 最近浏览

#### 7.3.1 保存最近浏览记录

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/portal/dashboards/:id/recent-view` |
| 认证 | 需登录 |
| 功能 | 记录用户浏览看板的最近时间及筛选快照 |

#### 7.3.2 最近浏览列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/portal/recent-dashboards` |
| 认证 | 需登录 |
| 功能 | 获取当前用户的最近浏览看板列表 |

---

## 8. 导出模块 (Export)

> 用户端接口，部分需鉴权。

### 8.1 导出记录

#### 8.1.1 导出记录列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/portal/export-records` |
| 认证 | 公开 |
| 功能 | 获取用户的导出记录列表（分页） |

**请求参数 (Query):**
- `userId` (string, required) - 用户ID
- `pageNo` (number, optional, 默认1)
- `pageSize` (number, optional, 默认20)

#### 8.1.2 导出记录详情

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/portal/export-records/:id` |
| 认证 | 公开 |
| 功能 | 获取单个导出记录的详细信息 |

### 8.2 导出任务

#### 8.2.1 创建导出任务

| 项目 | 内容 |
|------|------|
| 方法 | POST |
| 路径 | `/api/portal/dashboards/:dashboardId/export` |
| 认证 | 公开 |
| 功能 | 创建看板导出任务（支持PDF/Excel等格式） |

**请求参数 (Body JSON):**
- `userId` (string, required) - 用户ID
- `format` (string, required) - 导出格式
- `filters` (object, optional) - 筛选条件

---

## 9. 审计日志模块 (Audit)

> 所有接口需登录且管理员权限。

### 9.1 操作日志

#### 9.1.1 操作日志列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/logs/operations` |
| 认证 | 需管理员 |
| 功能 | 分页查询操作日志 |

**请求参数 (Query):**
- `pageNo` (number, optional)
- `pageSize` (number, optional)
- `keyword` (string, optional)

#### 9.1.2 操作日志详情

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/logs/operations/:id` |
| 认证 | 需管理员 |
| 功能 | 获取操作日志的详细信息（含请求快照） |

### 9.2 权限变更日志

#### 9.2.1 权限变更日志列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/logs/permission-changes` |
| 认证 | 需管理员 |
| 功能 | 分页查询权限变更日志（记录权限分配/撤销操作） |

### 9.3 发布日志

#### 9.3.1 发布日志列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/logs/publishes` |
| 认证 | 需管理员 |
| 功能 | 分页查询看板发布/下架日志 |

### 9.4 数据同步日志

#### 9.4.1 数据同步日志列表

| 项目 | 内容 |
|------|------|
| 方法 | GET |
| 路径 | `/api/admin/logs/data-syncs` |
| 认证 | 需管理员 |
| 功能 | 分页查询数据同步任务日志 |

---

## 附录: 接口汇总统计

| 模块 | 公开接口 | 需登录 | 需管理员 | 合计 |
|------|---------|--------|---------|------|
| Auth (认证) | 2 | 2 | 0 | 4 |
| Org (组织与账号) | 0 | 0 | 16 | 16 |
| Permission (权限中心) | 0 | 0 | 14 | 14 |
| Data (数据中心) | 0 | 0 | 24 | 24 |
| Dashboard (看板中心) | 0 | 0 | 10 | 10 |
| Publish (发布中心) | 0 | 0 | 6 | 6 |
| Portal (用户端) | 0 | 7 | 0 | 7 |
| Export (导出) | 3 | 0 | 0 | 3 |
| Audit (审计日志) | 0 | 0 | 5 | 5 |
| **总计** | **5** | **9** | **75** | **89** |
