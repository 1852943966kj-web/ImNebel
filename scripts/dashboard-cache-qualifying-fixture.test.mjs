import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildInsertChunks,
  chooseBenchmarkLinkage,
  configIfMatch,
  rewriteFixtureConfig,
  sourceSpecsForInput,
  sourceSpecForInput,
} from './dashboard-cache-qualifying-fixture.mjs';

test('buildInsertChunks fills to exactly one million rows without over-inserting', () => {
  assert.deepEqual(buildInsertChunks(376_729, 1_000_000), [376_729, 376_729, 246_542]);
  assert.deepEqual(buildInsertChunks(1_000_000, 1_000_000), [1_000_000]);
  assert.throws(() => buildInsertChunks(0, 1_000_000), /source table has no rows/i);
});

test('sourceSpecForInput follows an input node back to the source table', () => {
  const flow = {
    flowVersion: 2,
    nodes: [
      { nodeId: 'source_sales', nodeType: 'source', config: { datasetId: '4', tableName: 'sales' } },
      { nodeId: 'group_sales', nodeType: 'aggregate', inputNodeId: 'source_sales', outputNodeId: 'sales_grouped' },
      { nodeId: 'chart_sales', nodeType: 'chart', inputNodeId: 'sales_grouped' },
    ],
  };

  assert.deepEqual(sourceSpecForInput(flow, 'sales_grouped', 'fallback', 'fallback_table'), {
    datasetId: '4',
    tableName: 'sales',
    physicalTable: 'ds_4__sales',
    primary: true,
  });
});

test('sourceSpecsForInput includes every upstream source table needed by v2 merge closures', () => {
  const flow = {
    flowVersion: 2,
    nodes: [
      { nodeId: 'source_sales', nodeType: 'source', config: { datasetId: '4', tableName: 'sales' } },
      { nodeId: 'source_lookup', nodeType: 'source', config: { datasetId: '5', tableName: 'lookup' } },
      {
        nodeId: 'merge_sales',
        nodeType: 'dataMerge',
        inputNodeId: 'source_sales',
        outputNodeId: 'sales_merged',
        config: {
          relations: [
            { rightInputNodeId: 'source_lookup', conditions: [{ leftField: 'sku', rightField: 'sku' }] },
            { rightDatasetId: '6', rightTableName: 'targets', conditions: [{ leftField: 'sku', rightField: 'sku' }] },
          ],
        },
      },
      { nodeId: 'chart_sales', nodeType: 'chart', inputNodeId: 'sales_merged' },
    ],
  };

  assert.deepEqual(
    sourceSpecsForInput(flow, 'sales_merged', 'fallback', 'fallback_table'),
    [
      { datasetId: '4', tableName: 'sales', physicalTable: 'ds_4__sales', primary: true },
      { datasetId: '5', tableName: 'lookup', physicalTable: 'ds_5__lookup', primary: false },
      { datasetId: '6', tableName: 'targets', physicalTable: 'ds_6__targets', primary: false },
    ],
  );
});

test('rewriteFixtureConfig remaps analysis and dataset references but preserves component ids', () => {
  const config = {
    components: [
      {
        id: 'comp_4_should_stay',
        viewConfig: {
          analysisTableId: '9',
          datasetId: '4',
          dashboardFilterBindings: [{ datasetId: '4', analysisTableId: '9' }],
          flowConfig: {
            nodes: [
              {
                nodeId: 'merge',
                nodeType: 'dataMerge',
                config: {
                  relations: [{ rightDatasetId: '4', rightTableName: 'lookup' }],
                },
              },
            ],
          },
        },
      },
    ],
  };

  assert.deepEqual(
    rewriteFixtureConfig(config, {
      analysisTableIds: new Map([['9', '109']]),
      datasetIds: new Map([['4', '104']]),
    }),
    {
      components: [
        {
          id: 'comp_4_should_stay',
          viewConfig: {
            analysisTableId: '109',
            datasetId: '104',
            dashboardFilterBindings: [{ datasetId: '104', analysisTableId: '109' }],
            flowConfig: {
              nodes: [
                {
                  nodeId: 'merge',
                  nodeType: 'dataMerge',
                  config: {
                    relations: [{ rightDatasetId: '104', rightTableName: 'lookup' }],
                  },
                },
              ],
            },
          },
        },
      ],
    },
  );
});

test('configIfMatch builds the config CAS token from dashboardConfigRevision', () => {
  assert.equal(configIfMatch('9', { dashboardConfigRevision: '1' }), '"config:9:1"');
  assert.equal(configIfMatch('9', {}), '"config:9:1"');
});

test('chooseBenchmarkLinkage promotes a component with a real dimension field', () => {
  const components = [
    { id: 'metric', viewConfig: { chartType: 'metricCard', yFields: [{ field: 'amount' }] } },
    { id: 'chart', viewConfig: { chartType: 'bar', xField: ['region'], yFields: [{ field: 'amount' }] } },
  ];

  assert.deepEqual(chooseBenchmarkLinkage(components), {
    componentId: 'chart',
    field: 'region',
  });
});
