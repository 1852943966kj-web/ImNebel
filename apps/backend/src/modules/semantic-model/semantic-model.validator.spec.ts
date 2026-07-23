import type { SemanticModelDefinition } from './semantic-model.types';
import {
  semanticModelContentFingerprint,
  validateSemanticModelDefinition,
} from './semantic-model.validator';

function validDefinition(): SemanticModelDefinition {
  return {
    tables: [
      {
        tableCode: 'orders',
        tableName: '订单',
        sourceId: 'source-1',
        schemaName: 'public',
        physicalTableName: 'orders',
        tableAlias: 'o',
        description: null,
        sortNo: 1,
      },
      {
        tableCode: 'customers',
        tableName: '客户',
        sourceId: 'source-1',
        schemaName: 'public',
        physicalTableName: 'customers',
        tableAlias: 'c',
        description: null,
        sortNo: 2,
      },
    ],
    fields: [
      {
        tableCode: 'orders',
        fieldCode: 'order_customer_id',
        fieldName: '客户编号',
        physicalFieldName: 'customer_id',
        dataType: 'bigint',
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
        tableCode: 'orders',
        fieldCode: 'order_amount',
        fieldName: '订单金额',
        physicalFieldName: 'amount',
        dataType: 'decimal',
        semanticRole: 'measure',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: 'sum',
        displayFormat: '#,##0.00',
        description: null,
        sortNo: 2,
      },
      {
        tableCode: 'customers',
        fieldCode: 'customer_id',
        fieldName: '客户编号',
        physicalFieldName: 'id',
        dataType: 'bigint',
        semanticRole: 'dimension',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: true,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: null,
        displayFormat: null,
        description: null,
        sortNo: 1,
      },
    ],
    relationships: [
      {
        relationshipCode: 'orders_customer',
        relationshipName: '订单客户',
        leftTableCode: 'orders',
        rightTableCode: 'customers',
        joinType: 'left',
        cardinality: 'many_to_one',
        joinConditions: [
          {
            leftFieldCode: 'order_customer_id',
            rightFieldCode: 'customer_id',
            operator: 'eq',
          },
        ],
        description: null,
        sortNo: 1,
      },
    ],
    metrics: [
      {
        metricCode: 'revenue',
        metricName: '销售收入',
        expression: 'SUM(order_amount)',
        fieldDependencies: ['order_amount'],
        metricDependencies: [],
        displayFormat: '#,##0.00',
        description: '订单金额之和',
        isAuthoritative: true,
        sortNo: 1,
      },
      {
        metricCode: 'revenue_taxed',
        metricName: '含税收入',
        expression: 'revenue * 1.13',
        fieldDependencies: [],
        metricDependencies: ['revenue'],
        displayFormat: '#,##0.00',
        description: null,
        isAuthoritative: false,
        sortNo: 2,
      },
    ],
  };
}

describe('semantic model validation', () => {
  it('accepts a complete acyclic model and creates an order-independent fingerprint', () => {
    const definition = validDefinition();

    expect(validateSemanticModelDefinition(definition)).toEqual({
      valid: true,
      issues: [],
    });

    const reordered: SemanticModelDefinition = {
      tables: [...definition.tables].reverse(),
      fields: [...definition.fields].reverse(),
      relationships: [...definition.relationships].reverse(),
      metrics: [...definition.metrics].reverse(),
    };
    expect(semanticModelContentFingerprint(reordered)).toBe(
      semanticModelContentFingerprint(definition),
    );
  });

  it('rejects missing relationship fields and incompatible JOIN types', () => {
    const definition = validDefinition();
    definition.relationships[0].joinConditions = [
      {
        leftFieldCode: 'missing_customer_id',
        rightFieldCode: 'order_amount',
        operator: 'eq',
      },
    ];

    const codes = validateSemanticModelDefinition(definition).issues.map(
      (issue) => issue.code,
    );

    expect(codes).toContain('RELATIONSHIP_LEFT_FIELD_NOT_FOUND');
    expect(codes).toContain('RELATIONSHIP_RIGHT_FIELD_WRONG_TABLE');
  });

  it('rejects a cyclic table relationship graph', () => {
    const definition = validDefinition();
    definition.tables.push({
      tableCode: 'regions',
      tableName: '区域',
      sourceId: 'source-1',
      schemaName: 'public',
      physicalTableName: 'regions',
      tableAlias: 'r',
      description: null,
      sortNo: 3,
    });
    definition.fields.push(
      {
        tableCode: 'regions',
        fieldCode: 'region_id',
        fieldName: '区域编号',
        physicalFieldName: 'id',
        dataType: 'bigint',
        semanticRole: 'dimension',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: true,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: null,
        displayFormat: null,
        description: null,
        sortNo: 1,
      },
      {
        tableCode: 'customers',
        fieldCode: 'customer_region_id',
        fieldName: '区域编号',
        physicalFieldName: 'region_id',
        dataType: 'bigint',
        semanticRole: 'dimension',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: null,
        displayFormat: null,
        description: null,
        sortNo: 2,
      },
      {
        tableCode: 'orders',
        fieldCode: 'order_region_id',
        fieldName: '区域编号',
        physicalFieldName: 'region_id',
        dataType: 'bigint',
        semanticRole: 'dimension',
        isVisible: true,
        isNullable: false,
        isPrimaryKey: false,
        isRlsCandidate: false,
        sensitiveTag: null,
        defaultAggregation: null,
        displayFormat: null,
        description: null,
        sortNo: 3,
      },
    );
    definition.relationships.push(
      {
        relationshipCode: 'customers_region',
        relationshipName: '客户区域',
        leftTableCode: 'customers',
        rightTableCode: 'regions',
        joinType: 'left',
        cardinality: 'many_to_one',
        joinConditions: [
          {
            leftFieldCode: 'customer_region_id',
            rightFieldCode: 'region_id',
            operator: 'eq',
          },
        ],
        description: null,
        sortNo: 2,
      },
      {
        relationshipCode: 'regions_orders',
        relationshipName: '区域订单',
        leftTableCode: 'regions',
        rightTableCode: 'orders',
        joinType: 'left',
        cardinality: 'one_to_many',
        joinConditions: [
          {
            leftFieldCode: 'region_id',
            rightFieldCode: 'order_region_id',
            operator: 'eq',
          },
        ],
        description: null,
        sortNo: 3,
      },
    );

    expect(validateSemanticModelDefinition(definition).issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'RELATIONSHIP_CYCLE' }),
      ]),
    );
  });

  it('rejects unknown metric dependencies and metric dependency cycles', () => {
    const definition = validDefinition();
    definition.metrics[0].metricDependencies = [
      'revenue_taxed',
      'missing_metric',
    ];

    const codes = validateSemanticModelDefinition(definition).issues.map(
      (issue) => issue.code,
    );

    expect(codes).toContain('METRIC_DEPENDENCY_NOT_FOUND');
    expect(codes).toContain('METRIC_DEPENDENCY_CYCLE');
  });

  it('rejects fields attached to missing tables', () => {
    const definition = validDefinition();
    definition.fields[0].tableCode = 'missing_table';

    expect(validateSemanticModelDefinition(definition).issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'FIELD_TABLE_NOT_FOUND' }),
      ]),
    );
  });
});
