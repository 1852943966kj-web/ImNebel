import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync('apps/admin/src/views/data-center/DataCenterHubView.vue', 'utf8');

assert.match(source, /<a-button[\s\S]*:aria-label="step\.actionLabel"[\s\S]*@click="openProductionStep\(step\.key\)"/);
assert.match(source, /@keydown\.enter\.prevent="openProductionStep\(step\.key\)"/);
assert.match(source, /@keydown\.space\.prevent="openProductionStep\(step\.key\)"/);
assert.match(source, /<a-button[^>]*class="dc-action-card__button"/);
assert.match(source, /@keydown\.enter\.prevent="activeTab = 'sources'"/);
assert.match(source, /@keydown\.space\.prevent="activeTab = 'sources'"/);
assert.doesNotMatch(source, /<a-card[^>]*class="dc-action-card"[^>]*@click=/);
console.log('data center keyboard access contract: PASS');
