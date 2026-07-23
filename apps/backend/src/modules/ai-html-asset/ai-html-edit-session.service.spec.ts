import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AiHtmlSecureAssetBundle } from '@sanqingqi/schemas';
import { AiHtmlAssetStatus } from '../../database/enums/ai-html-asset.enums';
import {
  AiHtmlAssetService,
  type AiHtmlOwnedAssetVersion,
} from './ai-html-asset.service';
import { AiHtmlEditSessionService } from './ai-html-edit-session.service';

const sha = (character: string) => 'sha256:' + character.repeat(64);

function bundle(html?: string): AiHtmlSecureAssetBundle {
  return {
    schemaVersion: 1,
    securityPolicyVersion: 'ai-html-security.v1',
    compilerVersion: 'ai-html-runtime.v1',
    html:
      html ??
      '<main data-ai-block-id="dashboard"><h1 data-ai-edit-key="title">Sales</h1></main>',
    styles: '.dashboard { display: grid; }',
    interactionPlan: { schemaVersion: 1, actions: [] },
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
          label: 'Sales dashboard',
          kind: 'section',
          selector: '[data-ai-block-id="dashboard"]',
          queryIds: [],
        },
      ],
      queryBindings: [],
      refreshPolicy: { mode: 'manual' },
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

function owned(
  overrides: Partial<AiHtmlOwnedAssetVersion> = {},
): AiHtmlOwnedAssetVersion {
  return {
    asset: {
      id: '42',
      assetName: 'Sales dashboard',
      semanticModelId: '11',
      semanticModelVersionId: '12',
      status: AiHtmlAssetStatus.EDITABLE,
      currentVersionId: '88',
      createdBy: '7',
      updatedBy: '7',
      createdAt: new Date('2026-07-16T00:00:00.000Z'),
      updatedAt: new Date('2026-07-16T00:00:00.000Z'),
    },
    version: {
      id: '88',
      assetId: '42',
      versionNo: 1,
      generationTaskId: '77',
      semanticModelId: '11',
      semanticModelVersionId: '12',
      semanticContentFingerprint: sha('a'),
      contextFingerprint: sha('b'),
      schemaVersion: 1,
      securityPolicyVersion: 'ai-html-security.v1',
      compilerVersion: 'ai-html-runtime.v1',
      htmlContent: 'unused',
      stylesContent: 'unused',
      interactionPlan: { schemaVersion: 1, actions: [] },
      trustedRuntime: 'unused',
      manifest: bundle().manifest,
      cspManifest: bundle().csp,
      fingerprints: bundle().fingerprints,
      validationSummary: {},
      createdBy: '7',
      createdAt: new Date('2026-07-16T00:00:00.000Z'),
    },
    bundle: bundle(),
    ...overrides,
  } as AiHtmlOwnedAssetVersion;
}

describe('AiHtmlEditSessionService', () => {
  const assetService = {
    loadOwnedAssetVersion: jest.fn(),
  };
  const service = new AiHtmlEditSessionService(
    assetService as unknown as AiHtmlAssetService,
  );

  beforeEach(() => jest.clearAllMocks());

  it('loads an explicitly owned formal version and builds its edit index', async () => {
    assetService.loadOwnedAssetVersion.mockResolvedValue(owned());

    const result = await service.describe('42', '7', '88');

    expect(assetService.loadOwnedAssetVersion).toHaveBeenCalledWith(
      '42',
      '88',
      '7',
    );
    expect(result).toMatchObject({
      mode: 'edit_index',
      publishable: false,
      asset: {
        source: 'secure_asset_version',
        assetVersionId: '88',
        isCurrentVersion: true,
      },
    });
    expect(result.blocks[0]?.editableNodes.map((node) => node.nodeId)).toEqual([
      'block:dashboard',
      'edit:dashboard:title',
    ]);
  });

  it('maps an invalid DOM index to a redacted 422 response', async () => {
    const fixture = owned();
    fixture.bundle = bundle('<main><h1>TOP_SECRET_HTML</h1></main>');
    assetService.loadOwnedAssetVersion.mockResolvedValue(fixture);

    let caught: unknown;
    try {
      await service.describe('42', '7');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(UnprocessableEntityException);
    const response = (caught as UnprocessableEntityException).getResponse();
    expect(response).toEqual({
      code: 'AI_HTML_EDIT_INDEX_INVALID',
      issues: [
        {
          path: 'manifest.blocks.dashboard',
          code: 'EDIT_BLOCK_DOM_MISSING',
        },
      ],
    });
    expect(JSON.stringify(response)).not.toContain('TOP_SECRET_HTML');
  });

  it('rejects an archived asset before creating edit state', async () => {
    const fixture = owned();
    fixture.asset.status = AiHtmlAssetStatus.ARCHIVED;
    assetService.loadOwnedAssetVersion.mockResolvedValue(fixture);

    await expect(service.describe('42', '7')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
