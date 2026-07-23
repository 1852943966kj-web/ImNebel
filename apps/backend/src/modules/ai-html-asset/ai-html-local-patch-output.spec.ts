import {
  AI_HTML_LOCAL_PATCH_ALLOWED_STYLE_PROPERTIES,
  computeAiHtmlLocalPatchContextFingerprint,
  type AiHtmlLocalPatchContextDescriptor,
} from '@sanqingqi/schemas';
import { buildAiHtmlLocalPatchMessages } from './ai-html-local-patch-prompt';
import {
  AiHtmlLocalPatchOutputError,
  parseAiHtmlLocalPatchOutput,
} from './ai-html-local-patch-output';

function context(): AiHtmlLocalPatchContextDescriptor {
  const value: AiHtmlLocalPatchContextDescriptor = {
    schemaVersion: 1,
    mode: 'local_patch_context',
    source: {
      assetId: '42',
      assetVersionId: '88',
      bundleFingerprint: 'sha256:' + 'a'.repeat(64),
      editIndexFingerprint: 'sha256:' + 'b'.repeat(64),
      blockId: 'trend',
      nodeId: 'edit:trend:title',
    },
    block: {
      label: 'Monthly trend',
      kind: 'visualization',
      htmlFragment:
        '<section data-ai-block-id="trend"><h2 data-ai-edit-key="title">Monthly trend</h2></section>',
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

describe('AI HTML M3-02 local patch model boundary', () => {
  it('builds local-only messages without trusted runtime or full-page fields', () => {
    const messages = buildAiHtmlLocalPatchMessages(
      'Make the title more concise',
      context(),
    );

    expect(messages).toHaveLength(2);
    expect(messages[0]?.content).toContain('不得输出 HTML');
    expect(messages[1]?.content).toContain('Make the title more concise');
    expect(messages[1]?.content).toContain('local_patch_context_json');
    expect(messages[1]?.content).not.toContain('trustedScript');
    expect(messages[1]?.content).not.toContain('TOP_SECRET_TRUSTED_RUNTIME');
    expect(messages[1]?.content).not.toContain('"document"');
    expect(messages[1]?.content).not.toContain('queryBindings');
  });

  it('parses a safe proposal and blocks query changes from direct application', () => {
    const safe = parseAiHtmlLocalPatchOutput(
      JSON.stringify({
        schemaVersion: 1,
        blockId: 'trend',
        textChanges: [{ editKey: 'title', text: 'Quarterly trend' }],
        styleDeclarations: [{ property: 'color', value: '#163d33' }],
        protectedChanges: [],
      }),
      context(),
    );
    expect(safe.impact).toMatchObject({
      applicable: true,
      queryBindings: 'unchanged',
    });

    const protectedProposal = parseAiHtmlLocalPatchOutput(
      JSON.stringify({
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
      }),
      context(),
    );
    expect(protectedProposal.impact).toMatchObject({
      applicable: false,
      queryBindings: 'confirmation_required',
      requiresExplicitConfirmation: true,
    });
  });

  it.each([
    ['markdown', '```json\n{}\n```'],
    ['invalid json', '{'],
    [
      'whole page',
      JSON.stringify({
        schemaVersion: 1,
        blockId: 'trend',
        textChanges: [],
        styleDeclarations: [],
        protectedChanges: [],
        html: '<main>rewrite</main>',
      }),
    ],
    [
      'other block',
      JSON.stringify({
        schemaVersion: 1,
        blockId: 'ranking',
        textChanges: [{ editKey: 'title', text: 'Ranking' }],
        styleDeclarations: [],
        protectedChanges: [],
      }),
    ],
  ])('rejects %s output', (_name, output) => {
    expect(() => parseAiHtmlLocalPatchOutput(output, context())).toThrow(
      AiHtmlLocalPatchOutputError,
    );
  });
});
