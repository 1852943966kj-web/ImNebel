# Claude Code Skills 安装包

> 导出日期：2026-06-04 | 5 个包 | 内含 25 个 Skill

## 📦 包清单

| 包名 | 大小 | 内含 | 来源 |
|------|------|------|------|
| `superpowers.zip` | 121 KB | 14个 Skill | [obra/superpowers](https://github.com/obra/superpowers) |
| `planning-with-files.zip` | 178 KB | 7个 Skill | [OthmanAdi/planning-with-files](https://github.com/OthmanAdi/planning-with-files) |
| `anthropic-skills.zip` | 15 KB | 2个 Skill | [anthropics/skills](https://github.com/anthropics/skills) |
| `find-skills.zip` | 2 KB | 1个 Skill | [vercel-labs/skills](https://github.com/vercel-labs/skills) |
| `web-design-guidelines.zip` | 1 KB | 1个 Skill | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) |

---

## 📋 各包详细内容

### 🔧 superpowers.zip（14个）— 完整开发生命周期

| 阶段 | Skill | 功能 |
|------|-------|------|
| 🧭 规划 | `brainstorming` | 强制9步设计流程，方案未批前不写代码 |
| | `writing-plans` | 拆分为2-5分钟可执行任务 |
| ⚙️ 执行 | `executing-plans` | 严格按计划文档逐步执行 |
| | `subagent-driven-development` | 子 Agent 隔离开发 |
| | `test-driven-development` | RED-GREEN-REFACTOR 循环 |
| | `dispatching-parallel-agents` | 多任务并行执行 |
| | `using-git-worktrees` | Git worktree 环境隔离 |
| 🔍 质检 | `systematic-debugging` | 4阶段根因分析 |
| | `verification-before-completion` | 完成前必须运行验证 |
| | `requesting-code-review` | 发起代码审查 |
| | `receiving-code-review` | 接收并处理代码审查 |
| | `finishing-a-development-branch` | 分支收尾合并 |
| 🔧 元技能 | `using-superpowers` | Superpowers 使用指南 |
| | `writing-skills` | 编写自定义 Skill |

### 📋 planning-with-files.zip（7个）— 持久化任务规划

| Skill | 语言 |
|-------|------|
| `planning-with-files` | English |
| `planning-with-files-zh` | 中文 |
| `planning-with-files-zht` | 繁体中文 |
| `planning-with-files-ar` | العربية |
| `planning-with-files-de` | Deutsch |
| `planning-with-files-es` | Español |
| `pi-planning-with-files` | π 版本（含扩展） |

### 🎨 anthropic-skills.zip（2个）— 官方出品

| Skill | 功能 |
|-------|------|
| `frontend-design` | 先确定设计方向再写代码，避免千篇一律蓝白风 |
| `webapp-testing` | Playwright E2E 自动化测试，自然语言生成用例 |

### 🔍 find-skills.zip（1个）

终端内搜索发现新 Skill，相当于 Skill 应用商店。

### 🎨 web-design-guidelines.zip（1个）

247条网页设计规范（布局、色彩、层级、可访问性）。

---

## 🚀 一键安装

解压后进入该目录，在终端运行：

```powershell
# 全部安装（PowerShell）
Get-ChildItem "*.zip" | ForEach-Object { npx skills add $_.FullName -y }

# 或挑需要的装
npx skills add ./superpowers.zip -y
npx skills add ./planning-with-files.zip -y
npx skills add ./anthropic-skills.zip -y
npx skills add ./find-skills.zip -y
npx skills add ./web-design-guidelines.zip -y
```

---

## ⚠️ 注意事项

1. **前提条件**：Node.js 18+，Git
2. **触发方式**：根据上下文自动激活，也可 `/<name>` 手动调用
3. **推荐上限**：保持 20-30 个以内，过多导致触发准确率下降
4. **安全审查**：全部通过 Gen / Socket / Snyk 三重扫描
