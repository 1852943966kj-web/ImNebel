import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const filePath = new URL('../apps/admin/src/views/analysis/AnalysisTableEditorView.vue', import.meta.url);
const source = await readFile(filePath, 'utf8');
const mountStart = source.indexOf('onMounted(async () => {');
assert.notEqual(mountStart, -1, 'missing onMounted block');

const scriptEnd = source.indexOf('</script>', mountStart);
assert.notEqual(scriptEnd, -1, 'missing script end after onMounted block');

const mountedBlock = source.slice(mountStart, scriptEnd);
assert.equal(
  mountedBlock.includes('repairStaleFieldReferences();'),
  false,
  'analysis editor must not auto-rewrite saved field references while opening',
);

console.log('analysis editor mount repair regression passed');
