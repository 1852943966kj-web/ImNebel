import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile('apps/admin/src/views/data-center/DatasetDetailView.vue', 'utf8');

assert.doesNotMatch(
  source,
  /cache\.fields\s*\?\?\s*await\s+getDatasetFields/,
  'Dataset detail must not reuse stale cached field governance metadata when loading fields.',
);

assert.match(
  source,
  /field\.sourceTableName\s*===\s*selectedTableName\.value/,
  'Dataset detail preview formatting must prefer metadata from the selected table.',
);

assert.match(
  source,
  /formatFieldValue\(value,\s*resolveBrowseField\(key\)\)/,
  'Dataset detail preview cells must format with the resolved field governance metadata.',
);

console.log('datasetDetailFieldGovernance tests passed');
