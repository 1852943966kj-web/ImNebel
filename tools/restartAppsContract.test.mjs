import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../scripts/restart-apps.ps1', import.meta.url), 'utf8');

assert.match(source, /\$PortalPort\s*=\s*5174/, '三端重启脚本必须声明用户端端口 5174');
assert.match(source, /\$StartPortal\s*=/, '三端重启脚本必须计算用户端启动范围');
assert.match(source, /Stop-WorkspaceAppProcessTree\s+['"]portal['"]\s+\$PortalPort/, '默认重启必须清理用户端旧进程树');
assert.match(
  source,
  /Start-AppProcess\s+['"]portal['"][\s\S]*@sanqingqi\/portal run dev[\s\S]*--host 0\.0\.0\.0/,
  '默认重启必须启动可访问的 Portal Vite 服务',
);
assert.match(source, /Portal:\s+http:\/\/localhost:5174/, '脚本必须输出用户端核验地址');
assert.match(source, /portal\.out\.log/, '脚本必须给出用户端日志入口');
assert.match(source, /function Stop-WorkspaceAppProcessTree/, '重启必须清理工作区应用进程树');
assert.match(source, /Get-CimInstance\s+Win32_Process/, '进程树清理必须读取父子进程关系');
assert.match(source, /ParentProcessId/, '进程树清理必须包含旧 watcher 的父进程');
assert.match(source, /Stop-WorkspaceAppProcessTree\s+['"]backend['"]\s+\$BackendPort/, '后端重启必须清理整棵 watcher 进程树');
assert.match(source, /Stop-WorkspaceAppProcessTree\s+['"]admin['"]\s+\$AdminPort/, '管理端重启必须清理整棵 Vite 进程树');
assert.match(source, /Stop-WorkspaceAppProcessTree\s+['"]portal['"]\s+\$PortalPort/, '用户端重启必须清理整棵 Vite 进程树');

console.log('restart apps contract tests passed');
