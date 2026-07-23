import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outdir = new URL('../.tmp-semantic-model-workbench-test/', import.meta.url);
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const outfile = new URL('semanticModelWorkbench.mjs', outdir);
await build({
  entryPoints: [
    'apps/admin/src/views/semantic-model/semanticModelWorkbench.ts',
  ],
  outfile: fileURLToPath(outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
});

const {
  cloneSemanticModelDefinition,
  emptySemanticModelDefinition,
  mergeDiscoveredSourceDefinition,
  selectedTableKeysForSource,
} = await import(pathToFileURL(fileURLToPath(outfile)).href);

const empty = emptySemanticModelDefinition();
assert.deepEqual(empty, {
  tables: [],
  fields: [],
  relationships: [],
  metrics: [],
});

const current = {
  tables: [
    {
      tableCode: 'orders',
      tableName: '业务订单',
      sourceId: '1',
      schemaName: 'public',
      physicalTableName: 'orders',
      tableAlias: 'ord',
      description: '人工维护说明',
      sortNo: 0,
    },
    {
      tableCode: 'customers',
      tableName: '客户',
      sourceId: '1',
      schemaName: 'public',
      physicalTableName: 'customers',
      tableAlias: 'cus',
      description: null,
      sortNo: 1,
    },
    {
      tableCode: 'targets',
      tableName: '目标',
      sourceId: '2',
      schemaName: null,
      physicalTableName: 'targets',
      tableAlias: 'target',
      description: null,
      sortNo: 2,
    },
  ],
  fields: [
    {
      tableCode: 'orders',
      fieldCode: 'order_amount',
      fieldName: '订单收入',
      physicalFieldName: 'amount',
      dataType: 'decimal',
      semanticRole: 'measure',
      isVisible: true,
      isNullable: true,
      isPrimaryKey: false,
      isRlsCandidate: false,
      sensitiveTag: null,
      defaultAggregation: 'avg',
      displayFormat: '#,##0.0',
      description: '人工字段配置',
      sortNo: 0,
    },
    {
      tableCode: 'orders',
      fieldCode: 'customer_fk',
      fieldName: '客户编号',
      physicalFieldName: 'customer_id',
      dataType: 'integer',
      semanticRole: 'dimension',
      isVisible: true,
      isNullable: false,
      isPrimaryKey: false,
      isRlsCandidate: true,
      sensitiveTag: null,
      defaultAggregation: null,
      displayFormat: null,
      description: null,
      sortNo: 1,
    },
    {
      tableCode: 'customers',
      fieldCode: 'customer_id',
      fieldName: '客户编号',
      physicalFieldName: 'id',
      dataType: 'integer',
      semanticRole: 'dimension',
      isVisible: true,
      isNullable: false,
      isPrimaryKey: true,
      isRlsCandidate: false,
      sensitiveTag: null,
      defaultAggregation: null,
      displayFormat: null,
      description: null,
      sortNo: 2,
    },
    {
      tableCode: 'targets',
      fieldCode: 'target_amount',
      fieldName: '目标额',
      physicalFieldName: 'amount',
      dataType: 'decimal',
      semanticRole: 'measure',
      isVisible: true,
      isNullable: true,
      isPrimaryKey: false,
      isRlsCandidate: false,
      sensitiveTag: null,
      defaultAggregation: 'sum',
      displayFormat: null,
      description: null,
      sortNo: 3,
    },
  ],
  relationships: [
    {
      relationshipCode: 'orders_customers',
      relationshipName: '订单客户',
      leftTableCode: 'orders',
      rightTableCode: 'customers',
      joinType: 'left',
      cardinality: 'many_to_one',
      joinConditions: [
        {
          leftFieldCode: 'customer_fk',
          rightFieldCode: 'customer_id',
          operator: 'eq',
        },
      ],
      description: null,
      sortNo: 0,
    },
  ],
  metrics: [
    {
      metricCode: 'revenue',
      metricName: '收入',
      expression: 'SUM(order_amount)',
      fieldDependencies: ['order_amount'],
      metricDependencies: [],
      displayFormat: '#,##0.00',
      description: null,
      isAuthoritative: true,
      sortNo: 0,
    },
    {
      metricCode: 'completion_rate',
      metricName: '完成率',
      expression: 'revenue / SUM(target_amount)',
      fieldDependencies: ['target_amount'],
      metricDependencies: ['revenue'],
      displayFormat: '0.0%',
      description: null,
      isAuthoritative: false,
      sortNo: 1,
    },
  ],
};

const incoming = {
  tables: [
    {
      tableCode: 'public_orders',
      tableName: 'orders',
      sourceId: '1',
      schemaName: 'public',
      physicalTableName: 'orders',
      tableAlias: 't1',
      description: null,
      sortNo: 0,
    },
  ],
  fields: [
    {
      tableCode: 'public_orders',
      fieldCode: 'public_orders_amount',
      fieldName: 'amount',
      physicalFieldName: 'amount',
      dataType: 'decimal',
      semanticRole: 'measure',
      isVisible: true,
      isNullable: true,
      isPrimaryKey: false,
      isRlsCandidate: false,
      sensitiveTag: null,
      defaultAggregation: 'sum',
      displayFormat: '#,##0.00',
      description: null,
      sortNo: 0,
    },
  ],
  relationships: [],
  metrics: [],
};

const discoveredTables = [
  {
    schemaName: 'public',
    physicalTableName: 'orders',
    tableKey: 'schema/public/orders',
  },
  {
    schemaName: 'public',
    physicalTableName: 'customers',
    tableKey: 'schema/public/customers',
  },
];
assert.deepEqual(
  selectedTableKeysForSource(current, '1', discoveredTables),
  ['schema/public/orders', 'schema/public/customers'],
);

const merged = mergeDiscoveredSourceDefinition(current, '1', incoming);
assert.equal(merged.definition.tables.length, 2);
assert.equal(merged.definition.tables[0].tableCode, 'targets');
const orders = merged.definition.tables.find(
  (table) => table.physicalTableName === 'orders',
);
assert.equal(orders.tableCode, 'orders');
assert.equal(orders.tableName, '业务订单');
assert.equal(orders.tableAlias, 'ord');
assert.equal(orders.description, '人工维护说明');

const amount = merged.definition.fields.find(
  (field) => field.physicalFieldName === 'amount' && field.tableCode === 'orders',
);
assert.equal(amount.fieldCode, 'order_amount');
assert.equal(amount.fieldName, '订单收入');
assert.equal(amount.defaultAggregation, 'avg');
assert.equal(amount.displayFormat, '#,##0.0');
assert.equal(amount.description, '人工字段配置');
assert.deepEqual(merged.impact.removedTableCodes, ['customers']);
assert.deepEqual(
  new Set(merged.impact.removedFieldCodes),
  new Set(['customer_fk', 'customer_id']),
);
assert.deepEqual(merged.impact.removedRelationshipCodes, [
  'orders_customers',
]);
assert.deepEqual(merged.impact.removedMetricCodes, []);
assert.equal(merged.definition.metrics.length, 2);

const removedAmount = mergeDiscoveredSourceDefinition(current, '1', {
  tables: [],
  fields: [],
  relationships: [],
  metrics: [],
});
assert.deepEqual(
  new Set(removedAmount.impact.removedMetricCodes),
  new Set(['revenue', 'completion_rate']),
);
assert.equal(removedAmount.definition.metrics.length, 0);
assert.equal(removedAmount.definition.tables.length, 1);

const cloned = cloneSemanticModelDefinition(current);
cloned.tables[0].tableName = 'changed';
assert.equal(current.tables[0].tableName, '业务订单');

console.log('semantic model workbench tests passed');
