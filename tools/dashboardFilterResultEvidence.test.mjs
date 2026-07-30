import assert from 'node:assert/strict';
import { summarizeDashboardFilterResult } from './dashboardFilterResultEvidence.mjs';

const component = {
  componentCode: 'chart-1',
  sourceRevision: 'source-7',
  sourceFingerprint: 'fingerprint-7',
  dataRevision: '3',
  permissionRevision: '10',
  status: 'fresh',
  rows: [{ category: 'A', value: 12 }],
  total: 1,
  categories: ['A'],
  series: [{ name: 'value', type: 'bar', data: [12] }],
};

const admin = summarizeDashboardFilterResult({
  data: {
    dashboardId: '20',
    dashboardConfigRevision: '155',
    dataRevision: '3',
    permissionRevision: '10',
    components: [component],
  },
}, ['chart-1']);
const portal = summarizeDashboardFilterResult({
  data: {
    dashboardId: '20',
    publishRevision: '99',
    dashboardConfigRevision: '155',
    dataRevision: '3',
    permissionRevision: '10',
    components: [{
      ...component,
      componentId: 'chart-1',
      status: 'cached',
    }],
  },
}, ['chart-1']);

assert.equal(admin.resultSignature, portal.resultSignature, '端点封装与发布身份不得污染数据结果签名');
assert.deepEqual(portal.revision, {
  dashboardId: '20',
  publishRevision: '99',
  dashboardConfigRevision: '155',
  dataRevision: '3',
  permissionRevision: '10',
});
assert.equal(portal.components[0].rowCount, 1);
assert.equal(portal.components[0].categoryCount, 1);
assert.deepEqual(portal.components[0].seriesLengths, [1]);
assert.equal(portal.components[0].missing, false);
assert.equal(portal.components[0].sourceRevision, 'source-7');
assert.equal(portal.components[0].sourceFingerprint, 'fingerprint-7');
assert.deepEqual(portal.components[0].preview.rows, [{ category: 'A', value: 12 }]);
assert.deepEqual(portal.components[0].preview.categories, ['A']);
assert.deepEqual(portal.components[0].preview.series[0].data, [12]);

const typedDifference = summarizeDashboardFilterResult({
  data: {
    dashboardId: '20',
    dashboardConfigRevision: '155',
    dataRevision: '3',
    permissionRevision: '10',
    components: [{ ...component, rows: [{ category: 'A', value: '12' }] }],
  },
}, ['chart-1']);
assert.notEqual(
  typedDifference.resultSignature,
  admin.resultSignature,
  '数值字符串与 number 的类型漂移必须改变结果签名',
);

for (const changedIdentity of [
  { dashboardConfigRevision: '156' },
  { dataRevision: '4' },
  { permissionRevision: '11' },
]) {
  const changedRevision = summarizeDashboardFilterResult({
    data: {
      dashboardId: '20',
      dashboardConfigRevision: '155',
      dataRevision: '3',
      permissionRevision: '10',
      ...changedIdentity,
      components: [component],
    },
  }, ['chart-1']);
  assert.notEqual(changedRevision.resultSignature, admin.resultSignature);
}

for (const changedSource of [
  { sourceRevision: 'source-8' },
  { sourceFingerprint: 'fingerprint-8' },
]) {
  const changedComponentIdentity = summarizeDashboardFilterResult({
    data: {
      dashboardId: '20',
      dashboardConfigRevision: '155',
      dataRevision: '3',
      permissionRevision: '10',
      components: [{ ...component, ...changedSource }],
    },
  }, ['chart-1']);
  assert.notEqual(changedComponentIdentity.resultSignature, admin.resultSignature);
}

const changed = summarizeDashboardFilterResult({
  data: { components: [{ ...component, rows: [{ category: 'A', value: 13 }] }] },
}, ['chart-1']);
assert.notEqual(changed.resultSignature, admin.resultSignature, '真实行变化必须改变结果签名');

const missing = summarizeDashboardFilterResult({ data: { components: [] } }, ['chart-1']);
assert.equal(missing.components[0].missing, true);
assert.notEqual(missing.resultSignature, admin.resultSignature);

console.log('dashboard filter result evidence tests passed');
