import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AI_HTML_MOCK_ASSET_SOURCE,
  AI_HTML_MOCK_DATA_ORIGIN,
  AI_HTML_MOCK_PREVIEW_MODE,
  AI_HTML_MOCK_PREVIEW_SCHEMA_VERSION,
  validateAiHtmlMockPreviewDescriptor,
  validateAiHtmlMockQueryRequest,
  validateAiHtmlMockQueryResult,
  type AiHtmlContractIssue,
  type AiHtmlMockAssetReference,
  type AiHtmlMockPreviewDescriptor,
  type AiHtmlMockQueryResult,
} from '@sanqingqi/schemas';
import { AiHtmlAssetStatus } from '../../database/enums/ai-html-asset.enums';
import {
  AiContextCompilerService,
  type AiContextCompilationResult,
} from '../ai-context/ai-context-compiler.service';
import {
  AiHtmlAssetService,
  type AiHtmlOwnedCurrentAsset,
} from './ai-html-asset.service';
import {
  AiHtmlMockGenerationError,
  aiHtmlMockAllowedFilterFields,
  aiHtmlMockGeneratedRowLimit,
  describeAiHtmlMockFields,
  generateAiHtmlMockQuery,
} from './ai-html-mock-data-generator';

type MockPreviewState = {
  current: AiHtmlOwnedCurrentAsset;
  compilation: AiContextCompilationResult;
  assetReference: AiHtmlMockAssetReference;
};

@Injectable()
export class AiHtmlMockPreviewService {
  constructor(
    private readonly assetService: AiHtmlAssetService,
    private readonly contextCompiler: AiContextCompilerService,
  ) {}

  async describe(
    assetId: string,
    actorId: string,
  ): Promise<AiHtmlMockPreviewDescriptor> {
    const state = await this.loadState(assetId, actorId);
    const { bundle } = state.current;
    let queries: AiHtmlMockPreviewDescriptor['queries'];
    try {
      queries = bundle.manifest.queryBindings.map((binding) => ({
        queryId: binding.queryId,
        blockIds: bundle.manifest.blocks
          .filter((block) => block.queryIds.includes(binding.queryId))
          .map((block) => block.blockId),
        maxRows: binding.maxRows,
        generatedRowLimit: aiHtmlMockGeneratedRowLimit(binding),
        fields: describeAiHtmlMockFields(binding, state.compilation.context),
      }));
    } catch (error) {
      throwGenerationError(error);
    }

    const warnings = queries
      .filter((query) => query.generatedRowLimit < query.maxRows)
      .map(
        (query) =>
          `${query.queryId} 仅生成 ${query.generatedRowLimit} 行稳定模拟数据`,
      );
    const descriptor: AiHtmlMockPreviewDescriptor = {
      schemaVersion: AI_HTML_MOCK_PREVIEW_SCHEMA_VERSION,
      mode: AI_HTML_MOCK_PREVIEW_MODE,
      publishable: false,
      asset: state.assetReference,
      dashboard: {
        dashboardId: bundle.manifest.dashboardId,
        viewport: bundle.manifest.viewport,
        refreshPolicy: bundle.manifest.refreshPolicy,
      },
      document: {
        html: bundle.html,
        styles: bundle.styles,
        trustedScript: bundle.trustedRuntime,
      },
      blocks: bundle.manifest.blocks.map((block) => ({
        blockId: block.blockId,
        label: block.label,
        kind: block.kind,
        queryIds: [...block.queryIds],
      })),
      queries,
      diagnostics: {
        dataOrigin: AI_HTML_MOCK_DATA_ORIGIN,
        containsRealData: false,
        physicalDataReads: 0,
        stableSeed: true,
        warnings: warnings.slice(0, 50),
      },
    };
    const validation = validateAiHtmlMockPreviewDescriptor(descriptor);
    if (!validation.ok)
      throwContractFailure(
        'AI_HTML_MOCK_DESCRIPTOR_INVALID',
        validation.issues,
      );
    return validation.value;
  }

  async query(
    assetId: string,
    queryIdInput: string,
    input: unknown,
    actorId: string,
  ): Promise<AiHtmlMockQueryResult> {
    const state = await this.loadState(assetId, actorId);
    const queryId = normalizeQueryId(queryIdInput);
    const binding = state.current.bundle.manifest.queryBindings.find(
      (candidate) => candidate.queryId === queryId,
    );
    if (!binding) throw new NotFoundException('AI_HTML_MOCK_QUERY_NOT_FOUND');

    const requestValidation = validateAiHtmlMockQueryRequest(
      input,
      this.allowedFilterFields(state, binding.queryId),
    );
    if (!requestValidation.ok) {
      throw new BadRequestException({
        code: 'AI_HTML_MOCK_QUERY_REQUEST_INVALID',
        issues: publicIssues(requestValidation.issues),
      });
    }

    let result: AiHtmlMockQueryResult;
    try {
      result = generateAiHtmlMockQuery({
        asset: state.assetReference,
        binding,
        context: state.compilation.context,
        contextFingerprint: state.compilation.contextFingerprint,
        request: requestValidation.value,
      });
    } catch (error) {
      throwGenerationError(error);
    }
    const validation = validateAiHtmlMockQueryResult(result);
    if (!validation.ok)
      throwContractFailure('AI_HTML_MOCK_RESULT_INVALID', validation.issues);
    return validation.value;
  }

  private async loadState(
    assetId: string,
    actorId: string,
  ): Promise<MockPreviewState> {
    const current = await this.assetService.loadOwnedCurrentAsset(
      assetId,
      actorId,
    );
    if (current.asset.status !== AiHtmlAssetStatus.EDITABLE) {
      throw new ConflictException('AI_HTML_MOCK_ASSET_NOT_EDITABLE');
    }
    const compilation = await this.contextCompiler.compilePublishedVersion(
      current.version.semanticModelVersionId,
    );
    if (
      compilation.source.semanticModelId !== current.version.semanticModelId ||
      compilation.source.semanticModelVersionId !==
        current.version.semanticModelVersionId ||
      compilation.source.semanticContentFingerprint !==
        current.version.semanticContentFingerprint ||
      compilation.contextFingerprint !== current.version.contextFingerprint
    ) {
      throw new ConflictException('AI_HTML_MOCK_SEMANTIC_CONTEXT_CHANGED');
    }
    return {
      current,
      compilation,
      assetReference: {
        source: AI_HTML_MOCK_ASSET_SOURCE,
        assetId: current.asset.id,
        assetName: current.asset.assetName,
        assetStatus: 'editable',
        assetVersionId: current.version.id,
        assetVersionNo: current.version.versionNo,
        semanticModelVersionId: current.version.semanticModelVersionId,
        artifactVersion: current.bundle.manifest.artifactVersion,
        bundleFingerprint: current.bundle.fingerprints.bundle,
      },
    };
  }

  private allowedFilterFields(
    state: MockPreviewState,
    queryId: string,
  ): Set<string> {
    const binding = state.current.bundle.manifest.queryBindings.find(
      (candidate) => candidate.queryId === queryId,
    );
    if (!binding) return new Set();
    const fields = aiHtmlMockAllowedFilterFields(binding);
    const targetBlocks = new Set(
      state.current.bundle.manifest.blocks
        .filter((block) => block.queryIds.includes(queryId))
        .map((block) => block.blockId),
    );
    state.current.bundle.interactionPlan.actions.forEach((action) => {
      if (
        action.operation === 'set_filter' &&
        action.field &&
        action.targetBlockIds.some((blockId) => targetBlocks.has(blockId))
      ) {
        fields.add(action.field);
      }
    });
    return fields;
  }
}

function normalizeQueryId(value: string): string {
  const queryId = String(value ?? '').trim();
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(queryId)) {
    throw new BadRequestException('AI_HTML_MOCK_QUERY_ID_INVALID');
  }
  return queryId;
}

function throwGenerationError(error: unknown): never {
  if (error instanceof AiHtmlMockGenerationError) {
    throw new UnprocessableEntityException({
      code: error.code,
      details: error.details,
    });
  }
  throw error;
}

function throwContractFailure(
  code: string,
  issues: AiHtmlContractIssue[],
): never {
  throw new InternalServerErrorException({
    code,
    issues: publicIssues(issues),
  });
}

function publicIssues(issues: AiHtmlContractIssue[]) {
  return issues.slice(0, 100).map(({ path, code }) => ({ path, code }));
}
