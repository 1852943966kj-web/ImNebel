import { projectAnalysisInputNode } from './analysis-flow-projection';

describe('analysis flow field projection completeness', () => {
  it('marks projection incomplete when a source only carries a dataset reference', () => {
    const projection = projectAnalysisInputNode({
      flowVersion: 2,
      nodes: [
        {
          nodeId: 'source',
          nodeType: 'source',
          outputNodeId: 'source_out',
          config: { datasetId: 'dataset-1' },
        },
        {
          nodeId: 'computed',
          nodeType: 'computedField',
          inputNodeId: 'source_out',
          outputNodeId: 'computed_out',
          config: { fieldName: '利润率' },
        },
      ],
    }, 'computed_out');

    expect(projection.outputFields).toEqual(['利润率']);
    expect(projection.outputFieldsComplete).toBe(false);
  });

  it('marks projection complete when the source declares its fields', () => {
    const projection = projectAnalysisInputNode({
      flowVersion: 2,
      nodes: [{
        nodeId: 'source',
        nodeType: 'source',
        outputNodeId: 'source_out',
        config: { fields: ['统计日期', '销售额'] },
      }],
    }, 'source_out');

    expect(projection.outputFields).toEqual(['统计日期', '销售额']);
    expect(projection.outputFieldsComplete).toBe(true);
  });
});
