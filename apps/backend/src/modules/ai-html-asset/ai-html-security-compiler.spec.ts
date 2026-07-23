import {
  AI_HTML_TRUSTED_RUNTIME_COMPILER_VERSION,
  stableFingerprint,
  validateAiHtmlSecureAssetBundle,
  type AiHtmlGenerationCandidateBundle,
} from '@sanqingqi/schemas';
import {
  AiHtmlSecurityValidationError,
  compileSecureAiHtmlAsset,
} from './ai-html-security-compiler';

function candidateBundle(): AiHtmlGenerationCandidateBundle {
  return {
    schemaVersion: 1,
    html: [
      '<main class="dashboard" data-ai-block-id="sales_overview">',
      '  <svg viewBox="0 0 20 20" aria-label="趋势"><path d="M0 15 L10 5 L20 10"></path></svg>',
      '  <button type="button">刷新</button>',
      '</main>',
    ].join('\n'),
    styles: [
      ':root { color-scheme: light; }',
      '.dashboard { display: grid; background: linear-gradient(#fff, #eef2f6); }',
      '@media (max-width: 720px) { .dashboard { grid-template-columns: 1fr; } }',
    ].join('\n'),
    interactionPlan: {
      schemaVersion: 1,
      actions: [
        {
          actionId: 'refresh_sales',
          trigger: 'click',
          sourceBlockId: 'sales_overview',
          operation: 'refresh_query',
          targetBlockIds: ['sales_overview'],
          queryId: 'monthly_sales',
        },
      ],
    },
    manifest: {
      schemaVersion: 1,
      dashboardId: 'sales_dashboard',
      artifactVersion: 'candidate-1',
      semanticModelVersion: 'sales_model@v1',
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
          semanticModelVersion: 'sales_model@v1',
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

function compile(candidate: AiHtmlGenerationCandidateBundle) {
  return compileSecureAiHtmlAsset(candidate, stableFingerprint(candidate));
}

function expectSecurityIssue(
  candidate: AiHtmlGenerationCandidateBundle,
  code: string,
): void {
  try {
    compile(candidate);
  } catch (error) {
    expect(error).toBeInstanceOf(AiHtmlSecurityValidationError);
    expect(
      (error as AiHtmlSecurityValidationError).issues.map(
        (current) => current.code,
      ),
    ).toContain(code);
    return;
  }
  throw new Error(`expected security issue ${code}`);
}

describe('AI HTML M2-05 security compiler', () => {
  it('deterministically compiles a valid candidate into a verifiable bundle', () => {
    const candidate = candidateBundle();
    const first = compile(candidate);
    const second = compile(candidate);

    expect(second).toEqual(first);
    expect(first.bundle.manifest.runtime).toEqual({
      mode: 'platform_compiled',
      compilerVersion: AI_HTML_TRUSTED_RUNTIME_COMPILER_VERSION,
    });
    expect(first.bundle.manifest.libraries).toEqual([]);
    expect(first.bundle.fingerprints.candidate).toBe(
      stableFingerprint(candidate),
    );
    expect(first.bundle.fingerprints.bundle).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(validateAiHtmlSecureAssetBundle(first.bundle)).toEqual({
      ok: true,
      value: first.bundle,
    });
    expect(first.validationSummary).toMatchObject({
      html: { blocks: 1, svgElements: 2 },
      css: { rules: 3 },
      interactionActions: 1,
    });
    expect(first.bundle.trustedRuntime).not.toMatch(
      /\beval\b|new Function|fetch\(|XMLHttpRequest|document\.write|innerHTML|localStorage/,
    );
    expect(first.bundle.trustedRuntime).toContain(
      "config.refreshPolicy.mode === 'on_open'",
    );
    expect(first.bundle.trustedRuntime).toContain('refreshAll(runtime)');
  });

  it('compiles bounded interval refresh without AI-authored executable code', () => {
    const candidate = candidateBundle();
    candidate.manifest.refreshPolicy = {
      mode: 'interval',
      intervalSeconds: 30,
    };
    const result = compile(candidate);
    expect(result.bundle.trustedRuntime).toContain(
      'config.refreshPolicy.intervalSeconds * 1000',
    );
    expect(result.bundle.trustedRuntime).toContain('"intervalSeconds":30');
  });

  it.each([
    ['<script>alert(1)</script>', 'HTML_TAG_FORBIDDEN'],
    ['<img src=x onerror="alert(1)">', 'HTML_EVENT_ATTRIBUTE_FORBIDDEN'],
    [
      '<meta http-equiv="refresh" content="0;url=https://evil.invalid">',
      'HTML_TAG_FORBIDDEN',
    ],
    ['<iframe src="https://evil.invalid"></iframe>', 'HTML_TAG_FORBIDDEN'],
    ['<form action="https://evil.invalid"></form>', 'HTML_TAG_FORBIDDEN'],
    ['<a href="https://evil.invalid">离开</a>', 'HTML_RESOURCE_URL_FORBIDDEN'],
    ['<svg><animate attributeName="x"></animate></svg>', 'SVG_TAG_FORBIDDEN'],
    [
      '<svg data-ai-block-id="sales_overview"><rect filter="url(https://evil.invalid/filter.svg#x)"></rect></svg>',
      'CSS_RESOURCE_URL_FORBIDDEN',
    ],
    [
      String.raw`<svg data-ai-block-id="sales_overview"><rect fill="u\72l(https://evil.invalid/fill.svg#x)"></rect></svg>`,
      'CSS_RESOURCE_URL_FORBIDDEN',
    ],
    [
      '<svg data-ai-block-id="sales_overview" xml:base="https://evil.invalid/"><use href="#shape"></use></svg>',
      'HTML_ATTRIBUTE_FORBIDDEN',
    ],
    [
      '<svg data-ai-block-id="sales_overview"><g xlink:onload="alert(1)"></g></svg>',
      'HTML_EVENT_ATTRIBUTE_FORBIDDEN',
    ],
    [
      '<svg data-ai-block-id="sales_overview"><style>@import "https://evil.invalid/a.css";</style></svg>',
      'SVG_TAG_FORBIDDEN',
    ],
    ['<math><mi>x</mi></math>', 'HTML_MATHML_FORBIDDEN'],
    [
      '</body><body data-ai-block-id="sales_overview">x</body>',
      'HTML_DOCUMENT_STRUCTURE_FORBIDDEN',
    ],
    [
      '<main data-ai-block-id="sales_overview" style="background:url(https://evil.invalid/a.png)"></main>',
      'CSS_RESOURCE_URL_FORBIDDEN',
    ],
  ])('rejects unsafe HTML: %s', (html, code) => {
    const candidate = candidateBundle();
    candidate.html = html;
    expectSecurityIssue(candidate, code);
  });

  it.each([
    ['@import "https://evil.invalid/a.css";', 'CSS_AT_RULE_FORBIDDEN'],
    [
      '.dashboard { background: url(https://evil.invalid/a.png); }',
      'CSS_RESOURCE_URL_FORBIDDEN',
    ],
    [
      String.raw`.dashboard { background: u\72l(https://evil.invalid/a.png); }`,
      'CSS_RESOURCE_URL_FORBIDDEN',
    ],
    [
      String.raw`.dashboard { width: e\78pression(alert(1)); }`,
      'CSS_FUNCTION_FORBIDDEN',
    ],
    [
      '.dashboard { background: image-set("https://evil.invalid/a.png" 1x); }',
      'CSS_RESOURCE_URL_FORBIDDEN',
    ],
    ['@document url(https://evil.invalid) {}', 'CSS_AT_RULE_FORBIDDEN'],
    [
      '@font-face { font-family: X; src: local("Arial"); }',
      'CSS_FUNCTION_FORBIDDEN',
    ],
  ])('rejects unsafe CSS: %s', (styles, code) => {
    const candidate = candidateBundle();
    candidate.styles = styles;
    expectSecurityIssue(candidate, code);
  });

  it('requires every manifest block exactly once and rejects unmanaged blocks', () => {
    const missing = candidateBundle();
    missing.html = '<main>缺少区块标识</main>';
    expectSecurityIssue(missing, 'HTML_BLOCK_MISSING');

    const duplicate = candidateBundle();
    duplicate.html =
      '<main data-ai-block-id="sales_overview"></main><aside data-ai-block-id="sales_overview"></aside>';
    expectSecurityIssue(duplicate, 'HTML_BLOCK_DUPLICATE');

    const unmanaged = candidateBundle();
    unmanaged.html =
      '<main data-ai-block-id="sales_overview"></main><aside data-ai-block-id="hidden_block"></aside>';
    expectSecurityIssue(unmanaged, 'HTML_BLOCK_NOT_IN_MANIFEST');
  });

  it('rejects undeclared query markers, duplicate DOM ids and oversized DOMs', () => {
    const unknownQuery = candidateBundle();
    unknownQuery.html =
      '<main data-ai-block-id="sales_overview" data-ai-query-id="unknown_query"></main>';
    expectSecurityIssue(unknownQuery, 'HTML_QUERY_NOT_IN_MANIFEST');

    const duplicateId = candidateBundle();
    duplicateId.html =
      '<main id="same" data-ai-block-id="sales_overview"><span id="same"></span></main>';
    expectSecurityIssue(duplicateId, 'HTML_ID_DUPLICATE');

    const oversized = candidateBundle();
    oversized.html = `<main data-ai-block-id="sales_overview">${'<i></i>'.repeat(
      5_001,
    )}</main>`;
    expectSecurityIssue(oversized, 'HTML_ELEMENT_LIMIT_EXCEEDED');
  });

  it('rejects a contract-valid manifest that would flood runtime queries', () => {
    const candidate = candidateBundle();
    candidate.manifest.queryBindings = Array.from(
      { length: 129 },
      (_, index) => ({
        ...candidate.manifest.queryBindings[0],
        queryId: `query_${index}`,
      }),
    );
    candidate.manifest.blocks[0].queryIds =
      candidate.manifest.queryBindings.map((binding) => binding.queryId);
    expectSecurityIssue(candidate, 'MANIFEST_QUERY_LIMIT_EXCEEDED');
  });

  it('rejects unapproved libraries and a stale candidate fingerprint', () => {
    const library = candidateBundle();
    library.manifest.libraries = [{ name: 'd3', version: '7.9.0' }];
    expectSecurityIssue(library, 'HTML_LIBRARY_NOT_APPROVED');

    const candidate = candidateBundle();
    expect(() =>
      compileSecureAiHtmlAsset(candidate, `sha256:${'0'.repeat(64)}`),
    ).toThrow(AiHtmlSecurityValidationError);
  });

  it('serializes declarative values without creating a script end tag', () => {
    const candidate = candidateBundle();
    candidate.interactionPlan.actions = [
      {
        actionId: 'safe_serialization',
        trigger: 'change',
        sourceBlockId: 'sales_overview',
        operation: 'set_filter',
        targetBlockIds: ['sales_overview'],
        field: '</script><script>alert(1)</script>',
      },
    ];
    const result = compile(candidate);
    expect(result.bundle.trustedRuntime).not.toContain('</script>');
    expect(result.bundle.trustedRuntime).toContain('\\u003c/script');
  });

  it('detects content and bundle fingerprint tampering', () => {
    const result = compile(candidateBundle());
    const tampered = structuredClone(result.bundle);
    tampered.html += '<p>tampered</p>';
    const validation = validateAiHtmlSecureAssetBundle(tampered);
    expect(validation.ok).toBe(false);
    if (!validation.ok) {
      expect(validation.issues.map((current) => current.code)).toEqual(
        expect.arrayContaining([
          'CONTENT_FINGERPRINT_MISMATCH',
          'BUNDLE_FINGERPRINT_MISMATCH',
        ]),
      );
    }
  });
});
