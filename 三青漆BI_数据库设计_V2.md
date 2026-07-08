# 三青漆BI 数据库设计 V2

> **V4 收口说明（2026-07-08）**：本文保留 V2 表结构说明，但当前实现已补齐 `partial` 同步状态、同步/操作日志真实操作人、发布访问控制字段、字段权限隐藏/脱敏、上传文件来源元数据和登录 `last_login_at` 更新。所有 bigint 主键在 API 层按字符串返回，前端不得依赖 JS number 精度。

## 文档信息

| 项目 | 内容 |
|------|------|
| 文档版本 | V2.0 |
| 更新日期 | 2026-06-08 |
| 数据库 | PostgreSQL |
| ORM框架 | TypeORM |

## 全局公共枚举

| 枚举名 | 值 | 说明 |
|--------|-----|------|
| `CommonStatus` | `active` / `inactive` | 通用启用状态 |
| `DashboardStatus` | `draft` / `pending` / `published` / `offline` / `archived` | 看板状态 |
| `DatasetStatus` | `draft` / `active` / `inactive` | 数据集状态 |
| `SyncTaskStatus` | `running` / `success` / `partial` / `failed` | 同步任务状态，单表部分失败时为 `partial` |

## 基类 `AppBaseEntity`（抽象类，不映射表）

所有实体继承自该类，包含以下公共字段：

| 字段名 | 类型 | 说明 |
|--------|------|------|
| id | bigint (PK, 自增) | 主键 |
| created_at | timestamp | 创建时间 |
| updated_at | timestamp | 更新时间 |

---

## 第一层：组织与账号 (org)

### 1.1 `sys_user` — 用户表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 用户ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| user_code | varchar(64) | **UNIQUE INDEX**, NOT NULL | 用户编码（登录名） |
| username | varchar(128) | NOT NULL | 用户姓名 |
| mobile | varchar(32) | NULLABLE | 手机号 |
| email | varchar(128) | NULLABLE | 邮箱 |
| password_hash | varchar(255) | NULLABLE, `select: false` | 密码哈希（默认不查询） |
| dept_id | bigint | NULLABLE | 所属部门ID |
| admin_level | varchar(32) | DEFAULT `'user'` | 管理员级别（admin/super/user等） |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |
| last_login_at | timestamp | NULLABLE | 最后登录时间 |

### 1.2 `sys_department` — 部门表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 部门ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dept_code | varchar(64) | **UNIQUE INDEX**, NOT NULL | 部门编码 |
| dept_name | varchar(128) | NOT NULL | 部门名称 |
| parent_id | bigint | NULLABLE | 父级部门ID |
| dept_path | varchar(512) | NULLABLE | 部门层级路径（如 /根/子/孙） |
| leader_user_id | bigint | NULLABLE | 部门负责人用户ID |
| sort_no | int | DEFAULT 0 | 排序号 |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |

### 1.3 `sys_role` — 角色表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 角色ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| role_code | varchar(64) | **UNIQUE INDEX**, NOT NULL | 角色编码 |
| role_name | varchar(128) | NOT NULL | 角色名称 |
| role_type | varchar(32) | NULLABLE | 角色类型（系统/自定义等） |
| description | varchar(512) | NULLABLE | 角色描述 |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |

### 1.4 `sys_user_role_rel` — 用户角色关联表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 关联ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| user_id | bigint | NOT NULL | 用户ID |
| role_id | bigint | NOT NULL | 角色ID |
| | | **UNIQUE INDEX** (`user_id`, `role_id`) | 联合唯一约束 |

### 1.5 `sys_user_owner_rel` — 用户业主关系表

记录用户与业主对象（如经销商、门店等）的关联关系，用于数据权限控制。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 关系ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| user_id | bigint | NOT NULL | 用户ID |
| owner_type | varchar(64) | **INDEX**, NOT NULL | 业主对象类型（如 dealer, store） |
| owner_object_code | varchar(128) | **INDEX**, NOT NULL | 业主对象编码 |
| owner_object_name | varchar(256) | NOT NULL | 业主对象名称 |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |
| effective_from | timestamp | NULLABLE | 有效期起始 |
| effective_to | timestamp | NULLABLE | 有效期截止 |

---

## 第二层：权限 (auth)

### 2.1 `auth_permission` — 权限表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 权限ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| permission_code | varchar(128) | **UNIQUE INDEX**, NOT NULL | 权限编码 |
| permission_name | varchar(128) | NOT NULL | 权限名称 |
| module_code | varchar(64) | NOT NULL | 所属模块编码 |
| permission_type | varchar(32) | NOT NULL | 权限类型（menu/button/api等） |
| parent_id | bigint | NULLABLE | 父级权限ID |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |

### 2.2 `auth_role_permission_rel` — 角色权限关联表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 关联ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| role_id | bigint | NOT NULL | 角色ID |
| permission_id | bigint | NOT NULL | 权限ID |
| | | **UNIQUE INDEX** (`role_id`, `permission_id`) | 联合唯一约束 |

### 2.3 `auth_dashboard_access_rule` — 看板访问规则表

控制哪些用户/角色/部门可以访问特定看板。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 规则ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dashboard_id | bigint | **INDEX**, NOT NULL | 看板ID |
| subject_type | varchar(32) | NOT NULL | 主体类型（user/role/dept） |
| subject_id | varchar(128) | **INDEX**, NOT NULL | 主体ID |
| subject_name | varchar(256) | NULLABLE | 主体名称（冗余） |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |

### 2.4 `auth_data_rule` — 数据行级权限规则表

用于控制用户能看到数据集中哪些行（行级安全）。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 规则ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dataset_id | bigint | **INDEX**, NOT NULL | 数据集ID |
| subject_type | varchar(32) | NOT NULL | 主体类型 |
| subject_id | varchar(128) | **INDEX**, NOT NULL | 主体ID |
| field_code | varchar(128) | **INDEX**, NOT NULL | 字段编码（规则作用字段） |
| operator | varchar(32) | NOT NULL | 运算符（eq/ne/in/between等） |
| rule_value | jsonb | NOT NULL | 规则值（支持复杂结构） |
| priority | int | DEFAULT 0 | 优先级（数值越高越优先） |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |

### 2.5 `auth_field_rule` — 字段级权限规则表

用于控制用户能看到数据集中哪些字段以及是否脱敏。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 规则ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dataset_id | bigint | NOT NULL | 数据集ID |
| field_code | varchar(128) | **INDEX**, NOT NULL | 字段编码 |
| subject_type | varchar(32) | NOT NULL | 主体类型 |
| subject_id | varchar(128) | **INDEX**, NOT NULL | 主体ID |
| access_type | varchar(32) | NOT NULL | 访问类型（visible/hidden/mask等） |
| mask_pattern | varchar(128) | NULLABLE | 脱敏模式（如 `***` 或正则） |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |

---

## 第三层：数据中心 (data)

### 3.1 `data_source` — 数据源表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 数据源ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| source_code | varchar(64) | **UNIQUE INDEX**, NOT NULL | 数据源编码 |
| source_name | varchar(128) | NOT NULL | 数据源名称 |
| source_type | varchar(32) | NOT NULL | 数据源类型（mysql/postgresql/api等） |
| connection_mode | varchar(32) | NOT NULL | 连接方式（直连/导入） |
| config_json | jsonb | DEFAULT `{}` | 连接配置（JSON格式） |
| sync_mode | varchar(32) | DEFAULT `'manual'` | 同步模式（manual/scheduled） |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |
| last_sync_at | timestamp | NULLABLE | 最后同步时间 |

### 3.2 `data_dataset` — 数据集表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 数据集ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dataset_code | varchar(64) | **UNIQUE INDEX**, NOT NULL | 数据集编码 |
| dataset_name | varchar(128) | NOT NULL | 数据集名称 |
| source_id | bigint | NOT NULL | 所属数据源ID |
| description | varchar(512) | NULLABLE | 描述 |
| status | enum(`draft`,`active`,`inactive`) | DEFAULT `'draft'` | 状态 |
| latest_data_at | timestamp | NULLABLE | 最近数据更新时间 |

### 3.3 `data_dataset_field` — 数据集字段表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 字段ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dataset_id | bigint | **INDEX**, NOT NULL | 所属数据集ID |
| physical_field_name | varchar(128) | NOT NULL | 物理字段名（数据库原始列名） |
| business_field_code | varchar(128) | **INDEX**, NOT NULL | 业务字段编码 |
| business_field_name | varchar(128) | NOT NULL | 业务字段名称 |
| field_type | varchar(32) | NOT NULL | 字段类型（string/number/date等） |
| source_table_name | varchar(128) | NULLABLE | 来源表名 |
| is_filterable | boolean | DEFAULT `false` | 是否可作为筛选条件 |
| is_groupable | boolean | DEFAULT `false` | 是否可分组 |
| is_aggregatable | boolean | DEFAULT `false` | 是否可聚合 |
| default_agg_type | varchar(32) | NULLABLE | 默认聚合方式（sum/avg/count等） |
| is_hidden | boolean | DEFAULT `false` | 是否隐藏 |
| sort_no | int | DEFAULT 0 | 排序号 |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |

### 3.4 `data_field_mapping` — 字段映射表

将物理字段映射到标准业务字段，用于多数据源统一。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 映射ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dataset_id | bigint | NOT NULL | 数据集ID |
| physical_field_name | varchar(128) | NOT NULL | 物理字段名 |
| standard_field_code | varchar(128) | NOT NULL | 标准字段编码 |
| standard_field_name | varchar(128) | NOT NULL | 标准字段名称 |
| mapping_note | varchar(512) | NULLABLE | 映射备注 |

### 3.5 `data_computed_field` — 计算字段表

基于已有字段通过表达式计算得出的衍生字段。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 计算字段ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dataset_id | bigint | **INDEX**, NOT NULL | 数据集ID |
| field_code | varchar(128) | NOT NULL | 字段编码 |
| field_name | varchar(128) | NOT NULL | 字段名称 |
| formula_expr | text | NOT NULL | 计算公式表达式 |
| return_type | varchar(32) | NOT NULL | 返回类型 |
| description | varchar(512) | NULLABLE | 描述 |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |

### 3.6 `data_sync_task` — 同步任务表

记录数据同步任务的执行信息。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 任务ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| source_id | bigint | **INDEX**, NOT NULL | 数据源ID |
| dataset_id | bigint | NULLABLE | 数据集ID |
| task_type | varchar(32) | NOT NULL | 任务类型（full/incremental等） |
| trigger_type | varchar(32) | NOT NULL | 触发方式（manual/scheduled） |
| status | enum(`running`,`success`,`failed`) | DEFAULT `'running'` | 任务状态 |
| started_at | timestamp | NULLABLE | 开始时间 |
| ended_at | timestamp | NULLABLE | 结束时间 |
| error_message | text | NULLABLE | 错误信息 |
| operator_user_id | bigint | NULLABLE | 触发同步的真实操作人，系统任务可为 system |
| progress_message | varchar/text | NULLABLE | 同步进度或部分失败摘要 |

---

## 第四层：看板中心 (dashboard)

### 4.1 `bi_dashboard` — 看板表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 看板ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dashboard_code | varchar(64) | **UNIQUE INDEX**, NOT NULL | 看板编码 |
| dashboard_name | varchar(128) | NOT NULL | 看板名称 |
| description | varchar(512) | NULLABLE | 描述 |
| cover_image_url | varchar(512) | NULLABLE | 封面图URL |
| dataset_id | bigint | NOT NULL | 关联数据集ID |
| status | enum(`draft`,`pending`,`published`,`offline`,`archived`) | DEFAULT `'draft'` | 看板状态 |
| current_version_no | int | DEFAULT 1 | 当前版本号 |
| allow_export | boolean | DEFAULT `false` | 是否允许导出 |
| allow_detail_view | boolean | DEFAULT `false` | 是否允许查看明细 |

### 4.2 `bi_dashboard_version` — 看板版本表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 版本ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dashboard_id | bigint | **INDEX**, NOT NULL | 看板ID |
| version_no | int | NOT NULL | 版本号 |
| version_note | varchar(512) | NULLABLE | 版本说明 |
| config_json | jsonb | DEFAULT `{}` | 版本配置（图表布局等JSON） |
| is_current | boolean | DEFAULT `false` | 是否为当前版本 |

### 4.3 `bi_dashboard_tag_rel` — 看板标签关联表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 关联ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dashboard_id | bigint | **INDEX**, NOT NULL | 看板ID |
| tag_name | varchar(64) | **INDEX**, NOT NULL | 标签名称 |

---

## 第五层：发布中心 (publish)

### 5.1 `pub_catalog` — 发布目录表

用于看板在用户端的树形分类组织。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 目录ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| catalog_code | varchar(64) | **UNIQUE INDEX**, NOT NULL | 目录编码 |
| catalog_name | varchar(128) | NOT NULL | 目录名称 |
| parent_id | bigint | NULLABLE | 父级目录ID |
| sort_no | int | DEFAULT 0 | 排序号 |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |

### 5.2 `pub_category` — 发布分类表

用于看板的标签式分类。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 分类ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| category_code | varchar(64) | **UNIQUE INDEX**, NOT NULL | 分类编码 |
| category_name | varchar(128) | NOT NULL | 分类名称 |
| sort_no | int | DEFAULT 0 | 排序号 |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |

### 5.3 `pub_dashboard_publish` — 看板发布配置表

记录看板的发布设置（目录归属、分类、权限继承等）。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 发布配置ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dashboard_id | bigint | **INDEX**, NOT NULL | 看板ID |
| catalog_id | bigint | NULLABLE | 所属目录ID |
| category_id | bigint | NULLABLE | 所属分类ID |
| publish_status | enum(`draft`,`pending`,`published`,`offline`,`archived`) | DEFAULT `'draft'` | 发布状态 |
| published_at | timestamp | NULLABLE | 发布时间 |
| is_home_recommend | boolean | DEFAULT `false` | 是否首页推荐 |
| sort_weight | int | DEFAULT 0 | 排序权重 |
| allow_export | boolean | DEFAULT `false` | 用户端是否允许导出 |
| inherit_data_rule | boolean | DEFAULT `true` | 是否继承数据行级权限 |
| allow_cross_dept | boolean | DEFAULT `false` | 是否允许跨部门访问 |

### 5.4 `pub_dashboard_scope_rule` — 发布范围规则表

控制发布后的看板在用户端的可见范围。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 规则ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dashboard_id | bigint | **INDEX**, NOT NULL | 看板ID |
| subject_type | varchar(32) | NOT NULL | 主体类型（user/role/dept） |
| subject_id | varchar(128) | **INDEX**, NOT NULL | 主体ID |
| subject_name | varchar(256) | NULLABLE | 主体名称 |
| status | enum(`active`,`inactive`) | DEFAULT `'active'` | 状态 |

---

## 第六层：用户端 (portal)

### 6.1 `user_dashboard_favorite` — 用户收藏表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 收藏ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| user_id | bigint | NOT NULL | 用户ID |
| dashboard_id | bigint | NOT NULL | 看板ID |
| | | **UNIQUE INDEX** (`user_id`, `dashboard_id`) | 用户对看板只能收藏一次 |

### 6.2 `user_dashboard_recent` — 用户最近浏览表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 浏览记录ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| user_id | bigint | NOT NULL | 用户ID |
| dashboard_id | bigint | NOT NULL | 看板ID |
| last_viewed_at | timestamp | NOT NULL | 最近浏览时间 |
| last_filter_snapshot | jsonb | DEFAULT `{}` | 上次筛选快照 |
| view_count | int | DEFAULT 0 | 浏览次数 |
| | | **UNIQUE INDEX** (`user_id`, `dashboard_id`) | 用户对看板只有一条浏览记录 |

### 6.3 `user_dashboard_export_record` — 导出记录表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 导出记录ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| user_id | bigint | **INDEX**, NOT NULL | 用户ID |
| dashboard_id | bigint | **INDEX**, NOT NULL | 看板ID |
| export_type | varchar(32) | NOT NULL | 导出类型（pdf/excel/image等） |
| export_scope | jsonb | DEFAULT `{}` | 导出范围配置 |
| file_name | varchar(256) | NULLABLE | 生成的文件名 |
| status | enum(`running`,`success`,`failed`) | DEFAULT `'running'` | 导出状态 |
| error_message | text | NULLABLE | 错误信息 |

---

## 第七层：审计日志 (audit)

### 7.1 `log_operation` — 操作日志表

记录用户在系统中的操作行为。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 日志ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| operator_user_id | bigint | **INDEX**, NOT NULL | 操作人用户ID |
| module_code | varchar(64) | NOT NULL | 模块编码 |
| action_code | varchar(64) | NOT NULL | 操作编码（create/update/delete等） |
| object_type | varchar(64) | NOT NULL | 操作对象类型 |
| object_id | varchar(128) | NULLABLE | 操作对象ID |
| object_name | varchar(256) | NULLABLE | 操作对象名称 |
| result_status | varchar(32) | NOT NULL | 操作结果（success/failure） |
| request_snapshot | jsonb | DEFAULT `{}` | 请求快照 |

### 7.2 `log_permission_change` — 权限变更日志表

记录权限分配、撤销等变更操作的前后对比。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 日志ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| operator_user_id | bigint | **INDEX**, NOT NULL | 操作人用户ID |
| change_type | varchar(64) | NOT NULL | 变更类型（grant/revoke/update等） |
| target_type | varchar(64) | NOT NULL | 变更目标类型 |
| target_id | varchar(128) | NOT NULL | 变更目标ID |
| before_snapshot | jsonb | DEFAULT `{}` | 变更前快照 |
| after_snapshot | jsonb | DEFAULT `{}` | 变更后快照 |

### 7.3 `log_dashboard_publish` — 看板发布日志表

记录看板发布、下架等操作。

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 日志ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| dashboard_id | bigint | **INDEX**, NOT NULL | 看板ID |
| operator_user_id | bigint | **INDEX**, NOT NULL | 操作人用户ID |
| action_type | varchar(32) | NOT NULL | 操作类型（publish/offline/update等） |
| before_snapshot | jsonb | DEFAULT `{}` | 发布前快照 |
| after_snapshot | jsonb | DEFAULT `{}` | 发布后快照 |
| result_status | varchar(32) | NOT NULL | 操作结果 |

### 7.4 `log_data_sync` — 数据同步日志表

| 字段名 | 类型 | 约束 | 说明 |
|--------|------|------|------|
| id | bigint | PK, 自增 | 日志ID |
| created_at | timestamp | NOT NULL | 创建时间 |
| updated_at | timestamp | NOT NULL | 更新时间 |
| source_id | bigint | **INDEX**, NOT NULL | 数据源ID |
| dataset_id | bigint | NULLABLE | 数据集ID |
| task_id | bigint | NULLABLE | 同步任务ID |
| result_status | varchar(32) | NOT NULL | 同步结果（success/failure） |
| operator_user_id | bigint | NULLABLE | 触发同步的真实操作人，系统任务可为 system |
| summary | varchar(512) | NULLABLE | 同步摘要 |

---

## 附录：表清单汇总

| 层级 | 表名 | 说明 |
|------|------|------|
| 组织与账号 | `sys_user` | 用户表 |
| 组织与账号 | `sys_department` | 部门表 |
| 组织与账号 | `sys_role` | 角色表 |
| 组织与账号 | `sys_user_role_rel` | 用户角色关联表 |
| 组织与账号 | `sys_user_owner_rel` | 用户业主关系表 |
| 权限 | `auth_permission` | 权限表 |
| 权限 | `auth_role_permission_rel` | 角色权限关联表 |
| 权限 | `auth_dashboard_access_rule` | 看板访问规则表 |
| 权限 | `auth_data_rule` | 数据行级权限规则表 |
| 权限 | `auth_field_rule` | 字段级权限规则表 |
| 数据中心 | `data_source` | 数据源表 |
| 数据中心 | `data_dataset` | 数据集表 |
| 数据中心 | `data_dataset_field` | 数据集字段表 |
| 数据中心 | `data_field_mapping` | 字段映射表 |
| 数据中心 | `data_computed_field` | 计算字段表 |
| 数据中心 | `data_sync_task` | 同步任务表 |
| 看板中心 | `bi_dashboard` | 看板表 |
| 看板中心 | `bi_dashboard_version` | 看板版本表 |
| 看板中心 | `bi_dashboard_tag_rel` | 看板标签关联表 |
| 发布中心 | `pub_catalog` | 发布目录表 |
| 发布中心 | `pub_category` | 发布分类表 |
| 发布中心 | `pub_dashboard_publish` | 看板发布配置表 |
| 发布中心 | `pub_dashboard_scope_rule` | 发布范围规则表 |
| 用户端 | `user_dashboard_favorite` | 用户收藏表 |
| 用户端 | `user_dashboard_recent` | 用户最近浏览表 |
| 用户端 | `user_dashboard_export_record` | 导出记录表 |
| 审计日志 | `log_operation` | 操作日志表 |
| 审计日志 | `log_permission_change` | 权限变更日志表 |
| 审计日志 | `log_dashboard_publish` | 看板发布日志表 |
| 审计日志 | `log_data_sync` | 数据同步日志表 |

---

**共计 30 张数据表**（不含抽象基类），覆盖 7 个业务层级。
