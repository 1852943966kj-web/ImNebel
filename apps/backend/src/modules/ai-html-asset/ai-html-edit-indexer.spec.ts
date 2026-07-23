import type { AiHtmlSecureAssetBundle } from '@sanqingqi/schemas';
import {
  AiHtmlEditIndexError,
  buildAiHtmlEditSessionDescriptor,
  type AiHtmlEditIndexInput,
} from './ai-html-edit-indexer';

const bundleFingerprint = 'sha256:' + 'a'.repeat(64);

function bundle(html?: string): AiHtmlSecureAssetBundle {
  return {
    schemaVersion: 1,
    securityPolicyVersion: 'ai-html-security.v1',
    compilerVersion: 'ai-html-runtime.v1',
    html:
      html ??
      [
        '<main data-ai-block-id="dashboard">',
        '  <h1 data-ai-edit-key="title">销售驾驶舱</h1>',
        '  <section data-ai-block-id="trend">',
        '    <h2 data-ai-edit-key="title">月度趋势</h2>',
        '    <span data-ai-edit-key="subtitle">近十二个月</span>',
        '  </section>',
        '  <aside data-ai-block-id="filter">',
        '    <label data-ai-edit-key="label">区域</label>',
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
    trustedRuntime: '(() => {})();',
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
          label: '销售驾驶舱',
          kind: 'section',
          selector: '[data-ai-block-id="dashboard"]',
          queryIds: [],
        },
        {
          blockId: 'trend',
          label: '月度趋势',
          kind: 'visualization',
          selector: '[data-ai-block-id="trend"]',
          queryIds: ['monthly_sales'],
        },
        {
          blockId: 'filter',
          label: '区域筛选',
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
          defaultFilters: [{ field: 'region', operator: 'eq', value: '华东' }],
          sort: [{ field: 'order_month', direction: 'asc' }],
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
      candidate: 'sha256:' + '1'.repeat(64),
      html: 'sha256:' + '2'.repeat(64),
      styles: 'sha256:' + '3'.repeat(64),
      interactionPlan: 'sha256:' + '4'.repeat(64),
      trustedRuntime: 'sha256:' + '5'.repeat(64),
      manifest: 'sha256:' + '6'.repeat(64),
      csp: 'sha256:' + '7'.repeat(64),
      bundle: bundleFingerprint,
    },
  };
}

function input(
  overrides: Partial<AiHtmlEditIndexInput> = {},
): AiHtmlEditIndexInput {
  return {
    assetId: '42',
    assetName: '销售驾驶舱',
    assetStatus: 'editable',
    assetVersionId: '88',
    assetVersionNo: 1,
    isCurrentVersion: true,
    semanticModelVersionId: '12',
    bundle: bundle(),
    ...overrides,
  };
}

describe('AI HTML M3-01 edit indexer', () => {
  it('builds a deterministic block tree, DOM map and dependency index', () => {
    const first = buildAiHtmlEditSessionDescriptor(input());
    const second = buildAiHtmlEditSessionDescriptor(input());
    expect(second).toEqual(first);
    expect(first.indexFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(first.blockTree).toEqual([
      {
        blockId: 'dashboard',
        children: [
          { blockId: 'trend', children: [] },
          { blockId: 'filter', children: [] },
        ],
      },
    ]);
    expect(first.blocks.map((block) => block.blockId)).toEqual([
      'dashboard',
      'trend',
      'filter',
    ]);
    expect(first.blocks[1]).toMatchObject({
      parentBlockId: 'dashboard',
      depth: 1,
      order: 1,
      dependencies: {
        queryIds: ['monthly_sales'],
        fieldCodes: ['order_month', 'region', 'sales_amount'],
        sourceActionIds: ['refresh_trend'],
        targetActionIds: ['filter_region', 'refresh_trend'],
        linkedBlockIds: ['filter'],
      },
    });
    expect(first.blocks[1].editableNodes).toEqual([
      expect.objectContaining({
        nodeId: 'block:trend',
        role: 'block_root',
        selector: '[data-ai-block-id="trend"]',
      }),
      expect.objectContaining({
        nodeId: 'edit:trend:title',
        editKey: 'title',
        textPreview: '月度趋势',
      }),
      expect.objectContaining({
        nodeId: 'edit:trend:subtitle',
        editKey: 'subtitle',
        textPreview: '近十二个月',
      }),
    ]);
    expect(first.queryDependencies).toEqual([
      {
        queryId: 'monthly_sales',
        blockIds: ['trend'],
        source: 'orders',
        fieldCodes: ['order_month', 'region', 'sales_amount'],
        measureAliases: ['sales'],
      },
    ]);
    expect(first.interactionDependencies).toHaveLength(2);
    expect(first.diagnostics).toEqual({
      blockCount: 3,
      rootBlockCount: 1,
      editableNodeCount: 7,
      queryCount: 1,
      interactionCount: 2,
      rebuiltFromAssetVersion: true,
    });
  });

  it('rebuilds a different mapping when the formal asset version changes', () => {
    const first = buildAiHtmlEditSessionDescriptor(input());
    const nextBundle = bundle(
      [
        '<main data-ai-block-id="dashboard">',
        '  <aside data-ai-block-id="filter"><label data-ai-edit-key="label">区域</label></aside>',
        '  <section data-ai-block-id="trend"><h2 data-ai-edit-key="title">季度趋势</h2></section>',
        '</main>',
      ].join('\n'),
    );
    nextBundle.manifest.artifactVersion = 'candidate-2';
    nextBundle.fingerprints.bundle = 'sha256:' + 'b'.repeat(64);
    const rebuilt = buildAiHtmlEditSessionDescriptor(
      input({
        assetVersionId: '89',
        assetVersionNo: 2,
        isCurrentVersion: false,
        bundle: nextBundle,
      }),
    );
    expect(rebuilt.asset).toMatchObject({
      assetVersionId: '89',
      assetVersionNo: 2,
      isCurrentVersion: false,
      artifactVersion: 'candidate-2',
    });
    expect(rebuilt.blocks.map((block) => block.blockId)).toEqual([
      'dashboard',
      'filter',
      'trend',
    ]);
    expect(rebuilt.indexFingerprint).not.toBe(first.indexFingerprint);
  });

  it.each([
    {
      name: 'duplicate edit key in one block',
      html: '<main data-ai-block-id="dashboard"><span data-ai-edit-key="title">A</span><span data-ai-edit-key="title">B</span><section data-ai-block-id="trend"></section><aside data-ai-block-id="filter"></aside></main>',
      code: 'EDIT_KEY_DUPLICATE',
    },
    {
      name: 'editable node outside a block',
      html: '<p data-ai-edit-key="orphan">x</p><main data-ai-block-id="dashboard"><section data-ai-block-id="trend"></section><aside data-ai-block-id="filter"></aside></main>',
      code: 'EDIT_NODE_BLOCK_REQUIRED',
    },
    {
      name: 'manifest block missing from DOM',
      html: '<main data-ai-block-id="dashboard"><section data-ai-block-id="trend"></section></main>',
      code: 'EDIT_BLOCK_DOM_MISSING',
    },
  ])('rejects ambiguous DOM mapping: $name', ({ html, code }) => {
    expect(() =>
      buildAiHtmlEditSessionDescriptor(input({ bundle: bundle(html) })),
    ).toThrow(AiHtmlEditIndexError);
    try {
      buildAiHtmlEditSessionDescriptor(input({ bundle: bundle(html) }));
    } catch (error) {
      expect(error).toBeInstanceOf(AiHtmlEditIndexError);
      expect((error as AiHtmlEditIndexError).issues).toEqual(
        expect.arrayContaining([expect.objectContaining({ code })]),
      );
    }
  });
});
