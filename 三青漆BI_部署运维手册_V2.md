# 三青漆BI 部署运维手册 V2

## 1. 环境要求

| 组件 | 版本要求 | 说明 |
|------|----------|------|
| Node.js | >= 24.0.0 | 推荐使用 LTS 版本，可通过 `nvm` 管理 |
| PostgreSQL | 18 | 项目核心数据库 |
| npm | 默认（随 Node.js 安装） | 使用 npm Workspaces 管理多包 |
| Redis（可选） | >= 6.x | 用于可选缓存加速 |
| MinIO（可选） | >= 2023 | 用于文件存储（导出、图片等） |

### 推荐操作系统

- Windows 10/11
- macOS 12+
- Ubuntu 20.04+ / CentOS 7+

## 2. 安装步骤

### 2.1 克隆代码

```bash
git clone <仓库地址>
cd sanqingqi-bi
```

### 2.2 安装依赖

项目根目录执行：

```bash
npm install
```

此命令使用 npm Workspaces 特性，会自动安装 `apps/backend`、`apps/admin`、`apps/portal` 和 `packages/*` 下的所有依赖。

### 2.3 配置环境变量

在项目根目录创建 `.env` 文件，可从 `.env.example` 复制：

```bash
cp .env.example .env
```

修改 `.env` 中的关键配置：

```env
PORT=3000
DATABASE_URL=postgresql://postgres:123456@localhost:5432/sanqingqi_bi
REDIS_URL=redis://localhost:6379
MINIO_ENDPOINT=localhost
MINIO_PORT=9000
MINIO_ACCESS_KEY=minioadmin
MINIO_SECRET_KEY=minioadmin
DB_SYNCHRONIZE=true
JWT_SECRET=sanqingqi-bi-jwt-secret-dev
```

### 2.4 配置说明

- `PORT`: 后端 API 服务端口，默认 3000
- `DATABASE_URL`: PostgreSQL 连接字符串，格式为 `postgresql://用户名:密码@主机:端口/数据库名`
- `DB_SYNCHRONIZE`: 生产环境建议设为 `false`，由 DBA 管理 DDL
- `JWT_SECRET`: 生产环境务必更换为高强度随机字符串

## 3. 数据库初始化

### 3.1 创建数据库

使用 PostgreSQL 客户端（psql / pgAdmin / DataGrip）创建数据库：

```sql
CREATE DATABASE sanqingqi_bi;
```

确保数据库用户有该库的全部操作权限。

### 3.2 自动建表

后端使用 TypeORM 的 `synchronize: true` 功能（由 `.env` 中 `DB_SYNCHRONIZE=true` 控制）。启动后端服务时，框架会自动创建所有表结构。

如果 `synchronize` 关闭，则需要手动执行 DDL 脚本（后续提供）。

### 3.3 运行种子数据

```bash
cd apps/backend
npx ts-node src/database/seed.ts
```

种子脚本会执行以下操作：

1. 检查是否已存在数据，若已有则跳过
2. 清除所有旧数据（按外键安全顺序）
3. 创建 5 个部门（管理中心、销售部、市场部、财务中心、华东区）
4. 创建 4 个角色（超级管理员、管理员、报表制作者、普通用户）
5. 创建 5 个用户（admin、manager、builder、user_a、user_b）
6. 建立用户-角色关联
7. 创建 13 个功能权限
8. 分配角色-权限关联
9. 创建 2 个目录（经营看板总览、财务分析中心）
10. 创建 2 个分类（销售分析、费用分析）
11. 创建 2 个数据源（ERP销售数据库、财务月报Excel导入）
12. 创建 3 个数据集
13. 创建 3 个看板（销售经营总览、费用月度分析看板、区域销售业绩对比）
14. 创建对应的版本、发布配置和作用域规则

成功后输出：

```
[Seed] Seeding complete!
```

## 4. 启动服务

三青漆BI 有三个服务端，需分别在三个终端中启动。

### 4.1 启动后端 API（终端1）

```bash
npm run dev:backend
```

输出示例：

```
三青漆BI API running on http://localhost:3000
```

### 4.2 启动管理端（终端2）

```bash
npm run dev:admin
```

输出示例：

```
VITE v6.x  ready in xxx ms
Local: http://localhost:5173/
```

### 4.3 启动用户端（终端3）

```bash
npm run dev:portal
```

输出示例：

```
VITE v6.x  ready in xxx ms
Local: http://localhost:5174/
```

### 4.4 启动说明

| 服务 | 命令 | 端口 | 访问地址 |
|------|------|------|----------|
| 后端 API | `npm run dev:backend` | 3000 | http://localhost:3000 |
| 管理端 | `npm run dev:admin` | 5173 | http://localhost:5173 |
| 用户端 | `npm run dev:portal` | 5174 | http://localhost:5174 |

## 5. 验证部署

### 5.1 Health Check

访问后端地址验证运行状态：

```bash
curl http://localhost:3000/
```

应返回类似：

```json
{"code":0,"message":"success","data":"三青漆BI API is running"}
```

### 5.2 登录测试

**管理端** http://localhost:5173

使用以下账号测试：

| 用户名 | 密码 | 角色 |
|--------|------|------|
| admin | admin123 | 超级管理员 |
| manager | manager123 | 管理员 |
| builder | builder123 | 报表制作者 |

**用户端** http://localhost:5174

使用以下账号测试：

| 用户名 | 密码 | 角色 |
|--------|------|------|
| user_a | user123 | 普通用户 |
| user_b | user123 | 普通用户 |

### 5.3 检查要点

- 登录后页面正常渲染，无白屏或报错
- 管理端左侧菜单栏可展开，各页面能正常加载
- 用户端可看到已发布的看板列表
- 点击看板可进入详情页，图表能正常渲染

## 6. 常见问题

### 6.1 数据库连接失败

**错误表现**：后端启动时提示 `ECONNREFUSED` 或 `cannot connect to database`

**解决方法**：
1. 检查 PostgreSQL 服务是否启动
2. 确认 `.env` 中 `DATABASE_URL` 的密码、端口、数据库名是否正确
3. 确认数据库 `sanqingqi_bi` 已创建
4. 检查 PostgreSQL 是否允许外部连接（`pg_hba.conf`）

### 6.2 端口被占用

**错误表现**：启动时提示 `EADDRINUSE` 或 `port is already in use`

**解决方法**：
```bash
# 查看端口占用
netstat -ano | findstr :3000   # Windows
lsof -i :3000                   # macOS/Linux

# 关闭占用进程
kill -9 <PID>
```

或修改 `.env` 中的 `PORT` 变量。

### 6.3 编码问题

**错误表现**：控制台输出乱码，或数据库中文显示为 `????`

**解决方法**：
- Windows CMD/PowerShell 执行 `chcp 65001` 切换到 UTF-8 编码
- PostgreSQL 数据库编码需为 `UTF8`，可通过 `psql -l` 检查

### 6.4 npm install 失败

**错误表现**：`npm install` 报错，依赖安装不完整

**解决方法**：
```bash
# 清理缓存
npm cache clean --force
rm -rf node_modules package-lock.json
npm install
```

### 6.5 种子脚本报错

**错误表现**：运行 `npx ts-node src/database/seed.ts` 报错

**解决方法**：
1. 确认已在 `apps/backend` 目录下执行
2. 确认数据库已创建且连接正常
3. 确认 `.env` 文件在项目根目录存在

### 6.6 JWT 认证失败

**错误表现**：接口返回 401 未授权

**解决方法**：
1. 检查前端 localStorage 中 `accessToken` 是否存在
2. 检查 `.env` 中 `JWT_SECRET` 是否一致（前后端分别配置时需统一）

## 7. 环境变量说明

| 变量名 | 必填 | 默认值 | 说明 |
|--------|------|--------|------|
| `PORT` | 否 | 3000 | 后端 API 服务端口 |
| `DATABASE_URL` | 是 | - | PostgreSQL 连接字符串 |
| `REDIS_URL` | 否 | redis://localhost:6379 | Redis 连接地址（可选） |
| `MINIO_ENDPOINT` | 否 | localhost | MinIO 服务地址 |
| `MINIO_PORT` | 否 | 9000 | MinIO 服务端口 |
| `MINIO_ACCESS_KEY` | 否 | minioadmin | MinIO 访问密钥 |
| `MINIO_SECRET_KEY` | 否 | minioadmin | MinIO 秘密密钥 |
| `DB_SYNCHRONIZE` | 否 | true | TypeORM 自动同步表结构（生产环境建议 false） |
| `JWT_SECRET` | 是 | - | JWT 签名密钥（生产环境必须更换） |
| `DEMO_MODE` | 否 | false | 设为 true 启动 Demo 模式 |

### Vite 前端环境变量

| 变量名 | 说明 |
|--------|------|
| `VITE_API_BASE` | 后端 API 地址，默认 `http://localhost:3000` |

可在前端项目的 `.env.development` 或 `apps/admin/.env` 中配置。
