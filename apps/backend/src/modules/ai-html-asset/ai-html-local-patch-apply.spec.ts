import {
  AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES,
  buildAiHtmlLocalPatchProposal,
  computeAiHtmlLocalPatchContextFingerprint,
  stableFingerprint,
  validateAiHtmlSecureAssetBundle,
  type AiHtmlGenerationCandidateBundle,
  type AiHtmlLocalPatchContextDescriptor,
} from '@sanqingqi/schemas';
import {
  AiHtmlLocalPatchApplyError,
  applyAiHtmlLocalPatchToBundle,
} from './ai-html-local-patch-apply';
import { compileSecureAiHtmlAsset } from './ai-html-security-compiler';

function candidate(): AiHtmlGenerationCandidateBundle {
  return {
    schemaVersion: 1,
    html: [
      '<main data-ai-block-id="dashboard">',
      '  <section data-ai-block-id="trend"><h2 data-ai-edit-key="title">Monthly trend</h2><p data-ai-edit-key="subtitle">Last 12 months</p></section>',
      '  <section data-ai-block-id="ranking"><h2 data-ai-edit-key="title">Top products</h2></section>',
      '</main>',
    ].join('\n'),
    styles: '.dashboard { display: grid; }',
    interactionPlan: {
      schemaVersion: 1,
      actions: [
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
        compilerVersion: 'pending-m2-05',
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
          blockId: 'ranking',
          label: 'Top products',
          kind: 'visualization',
          selector: '[data-ai-block-id="ranking"]',
          queryIds: ['product_rank'],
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
          defaultFilters: [],
          maxRows: 24,
        },
        {
          queryId: 'product_rank',
          semanticModelVersion: 'sales@v1',
          source: 'orders',
          fields: [],
          dimensions: ['product_name'],
          measures: [
            {
              field: 'sales_amount',
              aggregation: 'SUM',
              alias: 'sales',
            },
          ],
          defaultFilters: [],
          maxRows: 10,
        },
      ],
      refreshPolicy: { mode: 'on_open' },
    },
  };
}

function context(): AiHtmlLocalPatchContextDescriptor {
  const bundle = compileCandidate().bundle;
  const value: AiHtmlLocalPatchContextDescriptor = {
    schemaVersion: 1,
    mode: 'local_patch_context',
    source: {
      assetId: '42',
      assetVersionId: '88',
      bundleFingerprint: bundle.fingerprints.bundle,
      editIndexFingerprint: `sha256:${'b'.repeat(64)}`,
      blockId: 'trend',
      nodeId: 'edit:trend:title',
    },
    block: {
      label: 'Monthly trend',
      kind: 'visualization',
      htmlFragment:
        '<section data-ai-block-id="trend"><h2 data-ai-edit-key="title">Monthly trend</h2><p data-ai-edit-key="subtitle">Last 12 months</p></section>',
      editableNodes: [
        {
          nodeId: 'block:trend',
          role: 'block_root',
          editKey: null,
          tagName: 'section',
          textPreview: null,
        },
        {
          nodeId: 'edit:trend:title',
          role: 'text',
          editKey: 'title',
          tagName: 'h2',
          textPreview: 'Monthly trend',
        },
      ],
      queryDependencies: [
        {
          queryId: 'monthly_sales',
          blockIds: ['trend'],
          source: 'orders',
          fieldCodes: ['order_month', 'sales_amount'],
          measureAliases: ['sales'],
        },
      ],
      interactionDependencies: [],
    },
    policy: {
      scope: 'selected_block',
      wholeDocumentIncluded: false,
      realDataIncluded: false,
      trustedRuntimeIncluded: false,
      allowedOperations: ['replace_text', 'set_block_style'],
      allowedStyleProperties: [...AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES],
      protectedOperations: ['remove_query_binding', 'rebind_query'],
    },
    contextFingerprint: '',
  };
  value.contextFingerprint = computeAiHtmlLocalPatchContextFingerprint(value);
  return value;
}

describe('applyAiHtmlLocalPatchToBundle', () => {
  it('creates a validated bundle and diff from a scoped text/style patch', () => {
    const bundle = compileCandidate().bundle;
    const proposal = buildAiHtmlLocalPatchProposal(context(), {
      schemaVersion: 1,
      blockId: 'trend',
      textChanges: [{ editKey: 'title', text: 'Quarterly sales trend' }],
      styleDeclarations: [
        { property: 'color', value: '#163d33' },
        { property: 'background-color', value: '#f3f7f5' },
      ],
      protectedChanges: [],
    });
    expect(proposal.ok).toBe(true);
    if (!proposal.ok) throw new Error('proposal should be valid');

    const result = applyAiHtmlLocalPatchToBundle(bundle, proposal.value);

    expect(validateAiHtmlSecureAssetBundle(result.bundle).ok).toBe(true);
    expect(result.bundle.html).toContain('Quarterly sales trend');
    expect(result.bundle.html).toContain('Top products');
    expect(result.bundle.styles).toContain(
      'sanqingqi-ai-block-style:trend:start',
    );
    expect(result.bundle.styles).not.toContain(
      'sanqingqi-ai-block-style:ranking:start',
    );
    expect(result.bundle.trustedRuntime).toBe(bundle.trustedRuntime);
    expect(result.bundle.interactionPlan).toEqual(bundle.interactionPlan);
    expect(result.diff).toMatchObject({
      schemaVersion: 1,
      patchFingerprint: proposal.value.patchFingerprint,
      sourceBundleFingerprint: bundle.fingerprints.bundle,
      targetBundleFingerprint: result.bundle.fingerprints.bundle,
      changedFiles: ['html', 'styles'],
      changedBlockIds: ['trend'],
    });
    expect(result.diff.blockBefore).toContain('Monthly trend');
    expect(result.diff.blockAfter).toContain('Quarterly sales trend');
    expect(result.diff.fileFingerprints.html.before).toBe(
      bundle.fingerprints.html,
    );
    expect(result.diff.fileFingerprints.html.after).toBe(
      result.bundle.fingerprints.html,
    );
  });

  it('rejects protected query proposals and stale source bundles', () => {
    const bundle = compileCandidate().bundle;
    const protectedProposal = buildAiHtmlLocalPatchProposal(context(), {
      schemaVersion: 1,
      blockId: 'trend',
      textChanges: [],
      styleDeclarations: [],
      protectedChanges: [
        {
          kind: 'query_binding',
          operation: 'remove',
          queryId: 'monthly_sales',
          targetQueryId: null,
        },
      ],
    });
    expect(protectedProposal.ok).toBe(true);
    if (!protectedProposal.ok) throw new Error('proposal should be valid');
    expect(() =>
      applyAiHtmlLocalPatchToBundle(bundle, protectedProposal.value),
    ).toThrow(AiHtmlLocalPatchApplyError);

    const proposal = buildAiHtmlLocalPatchProposal(context(), {
      schemaVersion: 1,
      blockId: 'trend',
      textChanges: [{ editKey: 'title', text: 'Quarterly sales trend' }],
      styleDeclarations: [],
      protectedChanges: [],
    });
    expect(proposal.ok).toBe(true);
    if (!proposal.ok) throw new Error('proposal should be valid');
    proposal.value.source.bundleFingerprint = `sha256:${'0'.repeat(64)}`;

    expect(() => applyAiHtmlLocalPatchToBundle(bundle, proposal.value)).toThrow(
      AiHtmlLocalPatchApplyError,
    );
  });
});

function compileCandidate() {
  const value = candidate();
  return compileSecureAiHtmlAsset(value, stableFingerprint(value));
}
