# 三青漆BI 工程说明

## 目录结构

- `apps/backend`: NestJS 模块化单体后端
- `apps/admin`: Vue3 管理端
- `apps/portal`: Vue3 用户端
- `packages/schemas`: 前后端共享类型
- `docs`: 项目补充说明

## 当前已完成

1. Monorepo workspace 根结构
2. NestJS 后端模块骨架
3. Vue3 管理端与用户端双壳骨架
4. 共享 schema 初版
5. 环境变量样例

## 启动命令

### 安装依赖

```bash
npm install
```

### 启动后端

```bash
npm run dev:backend
```

### 启动管理端

```bash
npm run dev:admin
```

### 启动用户端

```bash
npm run dev:portal
```
