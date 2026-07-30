import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile('tools/portalPublishActivationQa.mjs', 'utf8');

assert.match(source, /maxDataRequestMs/, 'publish activation QA must bound the backend data stage separately');
assert.match(source, /maxCommitAfterResponseMs/, 'publish activation QA must bound visible commit after the data response');
assert.match(
  source,
  /normalResponse\.at\s*-\s*normalDataRequests\[0\]\.at\s*<=\s*maxDataRequestMs/,
  'normal activation must enforce the data-request stage bound',
);
assert.match(
  source,
  /normalRenderedAt\s*-\s*normalResponse\.at\s*<=\s*maxCommitAfterResponseMs/,
  'normal activation must enforce the post-response visible-commit bound',
);
assert.match(source, /endToEndObservedMs/, 'QA must continue recording the complete observed duration');

console.log('portal publish activation QA contract passed');
