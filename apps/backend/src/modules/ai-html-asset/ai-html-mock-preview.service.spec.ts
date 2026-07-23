import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type {
  AiHtmlSecureAssetBundle,
  AiSemanticContextV1,
} from '@sanqingqi/schemas';
import { AiHtmlAssetStatus } from '../../database/enums/ai-html-asset.enums';
import type { AiContextCompilationResult } from '../ai-context/ai-context-compiler.service';
import { AiContextCompilerService } from '../ai-context/ai-context-compiler.service';
import {
  AiHtmlAssetService,
  type AiHtmlOwnedCurrentAsset,
} from './ai-html-asset.service';
import { AiHtmlMockPreviewService } from './ai-html-mock-preview.service';

const semanticFingerprint = `sha256:${'1'.repeat(64)}`;
const contextFingerprint = `sha256:${'2'.repeat(64)}`;
const bundleFingerprint = `sha256:${'3'.repeat(64)}`;

const context: AiSemanticContextV1 = {
  schemaVersion: 1,
  compilerVersion: 'ai-semantic-context.v1',
  model: {
    code: 'sales',
    name: '销售模型',
    description: null,
    versionNo: 1,
    sourceFingerprint: semanticFingerprint,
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
          code: 'sales_amount',
          name: '销售额',
          description: null,
          dataType: 'number',
          role: 'measure',
          nullable: false,
          defaultAggregation: 'SUM',
          displayFormat: '#,##0',
        },
        {
          code: 'region',
          name: '区域',
          description: null,
          dataType: 'string',
          role: 'attribute',
          nullable: false,
          defaultAggregation: null,
          displayFormat: null,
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

const compilation: AiContextCompilationResult = {
  source: {
    semanticModelId: '7',
    semanticModelVersionId: '12',
    semanticModelVersionNo: 1,
    semanticContentFingerprint: semanticFingerprint,
  },
  context,
  canonicalJson: '{}',
  contextFingerprint,
  byteLength: 2,
  budget: {
    maxEntities: 10,
    maxFields: 100,
    maxRelationships: 20,
    maxMetrics: 50,
    maxBytes: 100_000,
  },
  counts: {
    source: { entities: 1, fields: 3, relationships: 0, metrics: 0 },
    included: { entities: 1, fields: 3, relationships: 0, metrics: 0 },
    excluded: {
      entitiesWithoutSafeFields: 0,
      invisibleFields: 0,
      sensitiveFields: 0,
      relationships: 0,
      metrics: 0,
      unsafeTextValues: 0,
    },
  },
  redactions: [],
};

function currentAsset(
  status: AiHtmlAssetStatus = AiHtmlAssetStatus.EDITABLE,
): AiHtmlOwnedCurrentAsset {
  const bundle = {
    schemaVersion: 1,
    securityPolicyVersion: 'ai-html-security.v1',
    compilerVersion: 'ai-html-runtime.v1',
    html: '<main data-ai-block-id="trend"></main>',
    styles: 'body { color: #111; }',
    interactionPlan: {
      schemaVersion: 1,
      actions: [
        {
          actionId: 'filter_region',
          trigger: 'change',
          sourceBlockId: 'trend',
          operation: 'set_filter',
          targetBlockIds: ['trend'],
          field: 'region',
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
          blockId: 'trend',
          label: '销售趋势',
          kind: 'visualization',
          selector: '[data-ai-block-id="trend"]',
          queryIds: ['monthly_sales'],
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
          sort: [{ field: 'order_month', direction: 'asc' }],
          maxRows: 24,
        },
      ],
      refreshPolicy: { mode: 'on_open' },
    },
    csp: {
      defaultSrc: ["'none'"],
      scriptSrc: ['nonce'],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'unsafe-inline'"],
      imgSrc: ['data:', 'blob:'],
      fontSrc: ['data:'],
      mediaSrc: ['data:', 'blob:'],
      connectSrc: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'none'"],
      frameSrc: ["'none'"],
      workerSrc: ["'none'"],
    },
    fingerprints: {
      candidate: `sha256:${'4'.repeat(64)}`,
      html: `sha256:${'5'.repeat(64)}`,
      styles: `sha256:${'6'.repeat(64)}`,
      interactionPlan: `sha256:${'7'.repeat(64)}`,
      trustedRuntime: `sha256:${'8'.repeat(64)}`,
      manifest: `sha256:${'9'.repeat(64)}`,
      csp: `sha256:${'a'.repeat(64)}`,
      bundle: bundleFingerprint,
    },
  } as AiHtmlSecureAssetBundle;
  return {
    asset: {
      id: '42',
      assetName: '销售驾驶舱',
      semanticModelId: '7',
      semanticModelVersionId: '12',
      status,
      currentVersionId: '88',
      createdBy: '9',
      updatedBy: '9',
      createdAt: new Date('2026-07-15T00:00:00Z'),
      updatedAt: new Date('2026-07-15T00:00:00Z'),
    },
    version: {
      id: '88',
      assetId: '42',
      versionNo: 1,
      generationTaskId: '31',
      semanticModelId: '7',
      semanticModelVersionId: '12',
      semanticContentFingerprint: semanticFingerprint,
      contextFingerprint,
      schemaVersion: 1,
      securityPolicyVersion: 'ai-html-security.v1',
      compilerVersion: 'ai-html-runtime.v1',
      htmlContent: bundle.html,
      stylesContent: bundle.styles,
      interactionPlan: bundle.interactionPlan,
      trustedRuntime: bundle.trustedRuntime,
      manifest: bundle.manifest,
      cspManifest: bundle.csp,
      fingerprints: bundle.fingerprints,
      validationSummary: {},
      createdBy: '9',
      createdAt: new Date('2026-07-15T00:00:00Z'),
    },
    bundle,
  };
}

describe('AiHtmlMockPreviewService', () => {
  const loadOwnedCurrentAsset = jest.fn();
  const compilePublishedVersion = jest.fn();
  let service: AiHtmlMockPreviewService;

  beforeEach(() => {
    jest.clearAllMocks();
    loadOwnedCurrentAsset.mockResolvedValue(currentAsset());
    compilePublishedVersion.mockResolvedValue(compilation);
    service = new AiHtmlMockPreviewService(
      { loadOwnedCurrentAsset } as unknown as AiHtmlAssetService,
      { compilePublishedVersion } as unknown as AiContextCompilerService,
    );
  });

  it('describes only the owned current secure asset with a hard mock gate', async () => {
    const result = await service.describe('42', '9');
    expect(loadOwnedCurrentAsset).toHaveBeenCalledWith('42', '9');
    expect(compilePublishedVersion).toHaveBeenCalledWith('12');
    expect(result).toMatchObject({
      mode: 'mock',
      publishable: false,
      asset: {
        source: 'secure_asset_current_version',
        assetId: '42',
        assetVersionId: '88',
      },
      diagnostics: { containsRealData: false, physicalDataReads: 0 },
    });
    expect(result.queries[0]).toMatchObject({
      queryId: 'monthly_sales',
      blockIds: ['trend'],
      generatedRowLimit: 12,
    });
  });

  it('returns a validated deterministic result for one bound queryId', async () => {
    const first = await service.query('42', 'monthly_sales', {}, '9');
    const second = await service.query('42', 'monthly_sales', {}, '9');
    expect(second).toEqual(first);
    expect(first).toMatchObject({
      mode: 'mock',
      publishable: false,
      queryId: 'monthly_sales',
      rowCount: 12,
      diagnostics: { containsRealData: false, physicalDataReads: 0 },
    });
  });

  it('rejects unbound filters and unknown queryIds', async () => {
    await expect(
      service.query(
        '42',
        'monthly_sales',
        {
          filters: [{ field: 'private_cost', operator: 'eq', value: 100 }],
        },
        '9',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.query('42', 'private_query', {}, '9'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('allows a published interaction field for its target queryId', async () => {
    const result = await service.query(
      '42',
      'monthly_sales',
      {
        filters: [{ field: 'region', operator: 'eq', value: '区域示例 01' }],
      },
      '9',
    );
    expect(result.rowCount).toBe(1);
    expect(result.rows[0]).not.toHaveProperty('region');
    expect(result.diagnostics.appliedFilterCount).toBe(1);
  });

  it('rejects archived assets and semantic context drift', async () => {
    loadOwnedCurrentAsset.mockResolvedValueOnce(
      currentAsset(AiHtmlAssetStatus.ARCHIVED),
    );
    await expect(service.describe('42', '9')).rejects.toBeInstanceOf(
      ConflictException,
    );

    compilePublishedVersion.mockResolvedValueOnce({
      ...compilation,
      contextFingerprint: `sha256:${'f'.repeat(64)}`,
    });
    await expect(service.describe('42', '9')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
