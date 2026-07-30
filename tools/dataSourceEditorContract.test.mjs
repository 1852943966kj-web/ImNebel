import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const view = await readFile('apps/admin/src/views/data-center/DataSourcesView.vue', 'utf8');
const service = await readFile('apps/admin/src/services/dataCenter.ts', 'utf8');
const types = await readFile('apps/admin/src/types/data-center.ts', 'utf8');

assert.match(view, /if \(normalized === 'csv'\) return 'CSV';/, '编辑 CSV 时必须保留 CSV 类型');
assert.match(view, /function isFileFormSourceType\(/, 'Excel 与 CSV 必须共用文件源判断');
assert.match(view, /!isEditing\.value && !uploadedFile\.value/, '编辑文件源元数据时不得强制重新上传文件');
assert.match(view, /Omit<DataSourceForm, 'sourceCode'>/, '更新表单不得包含不可更新的 sourceCode');
assert.match(service, /payload: DataSourceUpdateForm/, '更新 API 必须使用独立的更新类型');
assert.match(types, /export interface DataSourceUpdateForm/, '必须声明不含 sourceCode 的更新契约');

console.log('data source editor contract passed');
