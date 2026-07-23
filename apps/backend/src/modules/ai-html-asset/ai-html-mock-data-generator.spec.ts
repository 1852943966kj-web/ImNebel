import {
  AI_HTML_MOCK_ASSET_SOURCE,
  type AiHtmlMockAssetReference,
  type AiHtmlQueryBinding,
  type AiSemanticContextV1,
} from '@sanqingqi/schemas';
import {
  AiHtmlMockGenerationError,
  aiHtmlMockGeneratedRowLimit,
  describeAiHtmlMockFields,
  generateAiHtmlMockQuery,
} from './ai-html-mock-data-generator';

const asset: AiHtmlMockAssetReference = {
  source: AI_HTML_MOCK_ASSET_SOURCE,
  assetId: '42',
  assetName: '销售驾驶舱',
  assetStatus: 'editable',
  assetVersionId: '88',
  assetVersionNo: 1,
  semanticModelVersionId: '12',
  artifactVersion: 'candidate-1',
  bundleFingerprint: `sha256:${'a'.repeat(64)}`,
};

const context: AiSemanticContextV1 = {
  schemaVersion: 1,
  compilerVersion: 'ai-semantic-context.v1',
  model: {
    code: 'sales',
    name: '销售模型',
    description: null,
    versionNo: 1,
    sourceFingerprint: `sha256:${'b'.repeat(64)}`,
  },
  entities: [
    {
      code: 'orders',
      name: '订单',
      description: null,
      fields: [
        {
          code: 'order_month',
          name: '订单月份',
          description: null,
          dataType: 'temporal',
          role: 'dimension',
          nullable: false,
          defaultAggregation: null,
          displayFormat: 'YYYY-MM',
        },
        {
          code: 'region',
          name: '区域',
          description: null,
          dataType: 'string',
          role: 'dimension',
          nullable: false,
          defaultAggregation: null,
          displayFormat: null,
        },
        {
          code: 'active',
          name: '有效订单',
          description: null,
          dataType: 'boolean',
          role: 'attribute',
          nullable: false,
          defaultAggregation: null,
          displayFormat: null,
        },
        {
          code: 'sales_amount',
          name: '销售额',
          description: null,
          dataType: 'number',
          role: 'measure',
          nullable: false,
          defaultAggregation: 'SUM',
          displayFormat: '#,##0',
        },
      ],
    },
  ],
  relationships: [],
  metrics: [],
  policy: {
    dataAccess: 'query_bindings_only',
    rowLevelSecurity: 'server_enforced',
    fieldSecurity: 'server_enforced',
    containsDataRows: false,
    containsSql: false,
    containsUserContext: false,
    containsConnectionDetails: false,
    containsSecrets: false,
  },
};

function binding(
  overrides: Partial<AiHtmlQueryBinding> = {},
): AiHtmlQueryBinding {
  return {
    queryId: 'monthly_sales',
    semanticModelVersion: 'sales@v1',
    source: 'orders',
    fields: ['region', 'active'],
    dimensions: ['order_month'],
    measures: [{ field: 'sales_amount', aggregation: 'SUM', alias: 'sales' }],
    defaultFilters: [{ field: 'order_month', operator: 'current_year' }],
    sort: [{ field: 'order_month', direction: 'desc' }],
    maxRows: 24,
    ...overrides,
  };
}

describe('AI HTML deterministic mock data generator', () => {
  it('generates stable typed rows from semantic metadata only', () => {
    const input = {
      asset,
      binding: binding(),
      context,
      contextFingerprint: `sha256:${'c'.repeat(64)}`,
      request: {},
    };
    const first = generateAiHtmlMockQuery(input);
    const second = generateAiHtmlMockQuery(input);

    expect(second).toEqual(first);
    expect(first).toMatchObject({
      mode: 'mock',
      publishable: false,
      rowCount: 12,
      maxRows: 24,
      truncated: true,
      diagnostics: {
        containsRealData: false,
        physicalDataReads: 0,
        stableSeed: true,
        appliedFilterCount: 1,
      },
    });
    expect(first.rows[0]).toMatchObject({ order_month: '2025-12-01' });
    expect(first.fields.map((field) => [field.key, field.role])).toEqual([
      ['region', 'field'],
      ['active', 'field'],
      ['order_month', 'dimension'],
      ['sales', 'measure'],
    ]);
    expect(first.rows.every((row) => Number.isFinite(row.sales))).toBe(true);
    expect(JSON.stringify(first)).not.toMatch(
      /physical_orders|private_schema|connection|password/i,
    );
  });

  it('applies only bound runtime filters and preserves declared sorting', () => {
    const result = generateAiHtmlMockQuery({
      asset,
      binding: binding({ defaultFilters: [] }),
      context,
      contextFingerprint: `sha256:${'c'.repeat(64)}`,
      request: {
        filters: [{ field: 'region', operator: 'eq', value: '区域示例 03' }],
      },
    });

    expect(result.rowCount).toBe(1);
    expect(result.rows[0]).toMatchObject({
      region: '区域示例 03',
      order_month: '2025-03-01',
    });
    expect(result.diagnostics.appliedFilterCount).toBe(1);
  });

  it('honors maxRows and emits one row for a measure-only binding', () => {
    expect(aiHtmlMockGeneratedRowLimit(binding({ maxRows: 2 }))).toBe(2);
    const result = generateAiHtmlMockQuery({
      asset,
      binding: binding({
        fields: [],
        dimensions: [],
        defaultFilters: [],
        sort: [],
        maxRows: 100,
      }),
      context,
      contextFingerprint: `sha256:${'d'.repeat(64)}`,
      request: {},
    });
    expect(result.rowCount).toBe(1);
    expect(result.truncated).toBe(false);
    expect(Object.keys(result.rows[0] ?? {})).toEqual(['sales']);
  });

  it('rejects output alias collisions and fields outside published context', () => {
    expect(() =>
      describeAiHtmlMockFields(
        binding({
          measures: [
            {
              field: 'sales_amount',
              aggregation: 'SUM',
              alias: 'region',
            },
          ],
        }),
        context,
      ),
    ).toThrow(AiHtmlMockGenerationError);
    expect(() =>
      describeAiHtmlMockFields(binding({ fields: ['private_cost'] }), context),
    ).toThrow('AI_HTML_MOCK_FIELD_NOT_IN_CONTEXT');
  });

  it('skips unsupported asset defaults with an explicit diagnostic', () => {
    const result = generateAiHtmlMockQuery({
      asset,
      binding: binding({
        defaultFilters: [
          { field: 'order_month', operator: 'custom_calendar', value: 'x' },
        ],
      }),
      context,
      contextFingerprint: `sha256:${'e'.repeat(64)}`,
      request: {},
    });
    expect(result.rowCount).toBe(12);
    expect(result.diagnostics.appliedFilterCount).toBe(0);
    expect(result.diagnostics.warnings).toEqual([
      '默认筛选 order_month:custom_calendar 在模拟模式中未执行',
    ]);
  });
});
