import type { AiHtmlSecureAssetBundle } from '@sanqingqi/schemas';
import { buildAiHtmlEditSessionDescriptor } from './ai-html-edit-indexer';
import {
  AiHtmlLocalPatchContextError,
  buildAiHtmlLocalPatchContext,
} from './ai-html-local-patch-context';

function editSession() {
  return buildAiHtmlEditSessionDescriptor({
    assetId: '42',
    assetName: 'Sales dashboard',
    assetStatus: 'editable',
    assetVersionId: '88',
    assetVersionNo: 1,
    isCurrentVersion: true,
    semanticModelVersionId: '12',
    bundle: bundle(),
  });
}

function bundle(): AiHtmlSecureAssetBundle {
  const sha = (value: string) => 'sha256:' + value.repeat(64);
  return {
    schemaVersion: 1,
    securityPolicyVersion: 'ai-html-security.v1',
    compilerVersion: 'ai-html-runtime.v1',
    html: [
      '<main data-ai-block-id="dashboard">',
      '  <h1 data-ai-edit-key="title">Sales dashboard</h1>',
      '  <section data-ai-block-id="trend">',
      '    <h2 data-ai-edit-key="title">Monthly trend</h2>',
      '    <span data-ai-edit-key="subtitle">Twelve months</span>',
      '  </section>',
      '  <aside data-ai-block-id="filter">',
      '    <label data-ai-edit-key="label">Region</label>',
      '  </aside>',
      '</main>',
    ].join('\n'),
    styles: '.dashboard { display: grid; }',
    interactionPlan: {
      schemaVersion: 1,
      actions: [
        {
          actionId: 'filter_region',
          trigger: 'change',
          sourceBlockId: 'filter',
          operation: 'set_filter',
          targetBlockIds: ['trend'],
          field: 'region',
        },
        {
          actionId: 'refresh_trend',
          trigger: 'click',
          sourceBlockId: 'trend',
          operation: 'refresh_query',
          targetBlockIds: ['trend'],
          queryId: 'monthly_sales',
        },
      ],
    },
    trustedRuntime: 'TOP_SECRET_TRUSTED_RUNTIME',
    manifest: {
      schemaVersion: 1,
      dashboardId: 'sales_dashboard',
      artifactVersion: 'candidate-1',
      semanticModelVersion: 'sales@v1',
      entrypoints: {
        html: 'index.html',
        styles: 'styles.css',
        script: 'runtime.js',
      },
      runtime: {
        mode: 'platform_compiled',
        compilerVersion: 'ai-html-runtime.v1',
      },
      libraries: [],
      viewport: { width: 1440, height: 900, responsive: true },
      blocks: [
        {
          blockId: 'dashboard',
          label: 'Sales dashboard',
          kind: 'section',
          selector: '[data-ai-block-id="dashboard"]',
          queryIds: [],
        },
        {
          blockId: 'trend',
          label: 'Monthly trend',
          kind: 'visualization',
          selector: '[data-ai-block-id="trend"]',
          queryIds: ['monthly_sales'],
        },
        {
          blockId: 'filter',
          label: 'Region filter',
          kind: 'filter',
          selector: '[data-ai-block-id="filter"]',
          queryIds: [],
        },
      ],
      queryBindings: [
        {
          queryId: 'monthly_sales',
          semanticModelVersion: 'sales@v1',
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
          defaultFilters: [{ field: 'region', operator: 'eq', value: 'east' }],
          maxRows: 24,
        },
      ],
      refreshPolicy: { mode: 'on_open' },
    },
    csp: {
      defaultSrc: 'none',
      scriptSrc: 'nonce',
      scriptSrcAttr: 'none',
      styleSrc: 'inline',
      imageSrc: ['data', 'blob'],
      fontSrc: ['data'],
      mediaSrc: ['data', 'blob'],
      connectSrc: 'none',
      objectSrc: 'none',
      baseUri: 'none',
      formAction: 'none',
      frameSrc: 'none',
      workerSrc: 'none',
    },
    fingerprints: {
      candidate: sha('1'),
      html: sha('2'),
      styles: sha('3'),
      interactionPlan: sha('4'),
      trustedRuntime: sha('5'),
      manifest: sha('6'),
      csp: sha('7'),
      bundle: sha('8'),
    },
  };
}

describe('AI HTML M3-02 local patch context', () => {
  it('builds a deterministic selected-node context without the full document', () => {
    const session = editSession();
    const first = buildAiHtmlLocalPatchContext(
      session,
      'trend',
      'edit:trend:title',
    );
    const second = buildAiHtmlLocalPatchContext(
      session,
      'trend',
      'edit:trend:title',
    );

    expect(second).toEqual(first);
    expect(first.source).toMatchObject({
      assetId: '42',
      assetVersionId: '88',
      blockId: 'trend',
      nodeId: 'edit:trend:title',
    });
    expect(first.block.htmlFragment).toContain('Monthly trend');
    expect(first.block.htmlFragment).not.toContain('Sales dashboard');
    expect(first.block.htmlFragment).not.toContain('Region');
    expect(JSON.stringify(first)).not.toContain('TOP_SECRET_TRUSTED_RUNTIME');
    expect(first.block.queryDependencies.map((query) => query.queryId)).toEqual(
      ['monthly_sales'],
    );
    expect(
      first.block.interactionDependencies.map((action) => action.actionId),
    ).toEqual(['filter_region', 'refresh_trend']);
  });

  it('replaces nested block contents with stable placeholders for a parent block', () => {
    const context = buildAiHtmlLocalPatchContext(
      editSession(),
      'dashboard',
      'block:dashboard',
    );

    expect(context.block.htmlFragment).toContain(
      '<section data-ai-block-id="trend"></section>',
    );
    expect(context.block.htmlFragment).toContain(
      '<aside data-ai-block-id="filter"></aside>',
    );
    expect(context.block.htmlFragment).not.toContain('Monthly trend');
    expect(context.block.htmlFragment).not.toContain('Region');
  });

  it('rejects a node outside the selected block', () => {
    expect(() =>
      buildAiHtmlLocalPatchContext(editSession(), 'trend', 'edit:filter:label'),
    ).toThrow(AiHtmlLocalPatchContextError);
  });
});
