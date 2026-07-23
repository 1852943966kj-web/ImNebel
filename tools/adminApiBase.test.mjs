import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const requestSource = await readFile('apps/admin/src/utils/request.ts', 'utf8');
const apiSource = await readFile('apps/admin/src/services/api.ts', 'utf8');
const dataCenterSource = await readFile('apps/admin/src/services/dataCenter.ts', 'utf8');

assert.match(requestSource, /baseURL:\s*normalizeApiBase\(\)/, '管理端 axios 默认应走同源 /api 代理，避免预览联动直连 localhost:3000');
assert.match(requestSource, /function normalizeApiBase/, '管理端请求基址应统一归一化 VITE_API_BASE');
assert.doesNotMatch(requestSource, /baseURL:\s*import\.meta\.env\.VITE_API_BASE\s*\|\|\s*['"]http:\/\/localhost:3000['"]/, '管理端 axios 不应默认硬编码 localhost:3000');
assert.doesNotMatch(apiSource, /localhost:3000/, '管理端业务 API helper 不应硬编码 localhost:3000');
assert.doesNotMatch(dataCenterSource, /localhost:3000/, '管理端上传接口也应复用同源 API 基址');

console.log('admin api base tests passed');
