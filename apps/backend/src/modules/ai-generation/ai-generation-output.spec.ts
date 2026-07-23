import type {
  AiHtmlGenerationCandidateBundle,
  AiSemanticContextV1,
} from '@sanqingqi/schemas';
import {
  AiGenerationOutputError,
  parseAiGenerationCandidate,
} from './ai-generation-output';

const context: AiSemanticContextV1 = {
  schemaVersion: 1,
  compilerVersion: 'ai-semantic-context.v1',
  model: {
    code: 'sales',
    name: '销售',
    description: null,
    versionNo: 12,
    sourceFingerprint: `sha256:${'a'.repeat(64)}`,
  },
  entities: [
    {
      code: 'orders',
      name: '订单',
      description: null,
      fields: [
        {
          code: 'order_month',
          name: '月份',
          description: null,
          dataType: 'temporal',
          role: 'dimension',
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

function candidate(): AiHtmlGenerationCandidateBundle {
  return {
    schemaVersion: 1,
    html: '<main data-ai-block-id="sales_overview"></main>',
    styles: ':root { color: #111; }',
    interactionPlan: { schemaVersion: 1, actions: [] },
    manifest: {
      schemaVersion: 1,
      dashboardId: 'sales_dashboard',
      artifactVersion: 'candidate-1',
      semanticModelVersion: 'sales@v12',
      entrypoints: {
        html: 'index.html',
        styles: 'styles.css',
        script: 'runtime.js',
      },
      runtime: {
        mode: 'platform_compiled',
        compilerVersion: 'pending-m2-05',
      },
      libraries: [],
      viewport: { width: 1440, height: 900, responsive: true },
      blocks: [
        {
          blockId: 'sales_overview',
          label: '销售总览',
          kind: 'visualization',
          selector: '[data-ai-block-id="sales_overview"]',
          queryIds: ['monthly_sales'],
        },
      ],
      queryBindings: [
        {
          queryId: 'monthly_sales',
          semanticModelVersion: 'sales@v12',
          source: 'orders',
          fields: [],
          dimensions: ['order_month'],
          measures: [
            {
              field: 'sales_amount',
              aggregation: 'SUM',
              alias: 'sales',
            },
          ],
          defaultFilters: [],
          maxRows: 24,
        },
      ],
      refreshPolicy: { mode: 'on_open' },
    },
  };
}

describe('AI generation candidate output', () => {
  it('accepts a complete M0 bundle and produces a stable fingerprint', () => {
    const first = parseAiGenerationCandidate(
      JSON.stringify(candidate()),
      context,
    );
    const reordered = JSON.parse(JSON.stringify(candidate())) as Record<
      string,
      unknown
    >;
    const second = parseAiGenerationCandidate(
      JSON.stringify({
        manifest: reordered.manifest,
        styles: reordered.styles,
        html: reordered.html,
        interactionPlan: reordered.interactionPlan,
        schemaVersion: reordered.schemaVersion,
      }),
      context,
    );

    expect(first.bundle).toEqual(candidate());
    expect(first.fingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(second.fingerprint).toBe(first.fingerprint);
  });

  it.each([
    [
      'markdown wrapper',
      () => `\`\`\`json\n${JSON.stringify(candidate())}\n\`\`\``,
    ],
    [
      'raw script field',
      () => JSON.stringify({ ...candidate(), script: 'fetch("https://evil")' }),
    ],
    [
      'unknown query field',
      () => {
        const value = candidate();
        value.manifest.queryBindings[0].fields = ['private_cost'];
        return JSON.stringify(value);
      },
    ],
    [
      'unknown source',
      () => {
        const value = candidate();
        value.manifest.queryBindings[0].source = 'physical_orders';
        return JSON.stringify(value);
      },
    ],
  ])('rejects %s without returning raw content', (_name, buildContent) => {
    let error: unknown;
    try {
      parseAiGenerationCandidate(buildContent(), context);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(AiGenerationOutputError);
    expect(JSON.stringify(error)).not.toContain('private_cost');
    expect(JSON.stringify(error)).not.toContain('physical_orders');
    expect(JSON.stringify(error)).not.toContain('https://evil');
  });
});
