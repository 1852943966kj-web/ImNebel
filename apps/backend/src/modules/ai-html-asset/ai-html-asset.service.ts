import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  stableFingerprint,
  validateAiHtmlGenerationCandidateAgainstContext,
  validateAiHtmlGenerationCandidateBundle,
  validateAiHtmlSecureAssetBundle,
  type AiHtmlContractIssue,
  type AiHtmlSecureAssetBundle,
} from '@sanqingqi/schemas';
import { DataSource, type EntityManager } from 'typeorm';
import {
  AiGenerationTaskEntity,
  AiHtmlAssetEntity,
  AiHtmlAssetVersionEntity,
  AiHtmlLocalPatchTaskEntity,
} from '../../database/entities';
import { AiGenerationTaskStatus } from '../../database/enums/ai-generation.enums';
import {
  AiHtmlAssetStatus,
  AiHtmlAssetVersionSourceKind,
  AiHtmlLocalPatchTaskStatus,
} from '../../database/enums/ai-html-asset.enums';
import {
  AiContextCompilerService,
  type AiContextCompilationResult,
} from '../ai-context/ai-context-compiler.service';
import { semanticModelVersionReference } from '../ai-generation/ai-generation-prompt';
import {
  AiHtmlSecurityValidationError,
  compileSecureAiHtmlAsset,
  type AiHtmlSecurityCompilationResult,
} from './ai-html-security-compiler';
import {
  AiHtmlLocalPatchApplyError,
  applyAiHtmlLocalPatchToBundle,
} from './ai-html-local-patch-apply';

type PromotionInput = {
  assetName: string;
};

export type AiHtmlOwnedAssetVersion = {
  asset: AiHtmlAssetEntity;
  version: AiHtmlAssetVersionEntity;
  bundle: AiHtmlSecureAssetBundle;
};

export type AiHtmlOwnedCurrentAsset = AiHtmlOwnedAssetVersion;

@Injectable()
export class AiHtmlAssetService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly contextCompiler: AiContextCompilerService,
  ) {}

  async promoteGenerationTask(
    taskIdInput: string,
    input: PromotionInput,
    actorId: string,
  ): Promise<Record<string, unknown>> {
    const taskId = normalizeId(taskIdInput, 'AI_GENERATION_TASK_ID_INVALID');
    const assetName = normalizeAssetName(input.assetName);
    const sourceTask = await this.dataSource
      .getRepository(AiGenerationTaskEntity)
      .findOne({ where: { id: taskId, createdBy: actorId } });
    if (!sourceTask)
      throw new NotFoundException('AI_GENERATION_TASK_NOT_FOUND');

    const existing = await this.findExistingPromotion(taskId, actorId);
    if (existing)
      return this.toAssetView(existing.asset, existing.version, true);
    assertPromotableTask(sourceTask);

    const compilation = await this.contextCompiler.compilePublishedVersion(
      sourceTask.semanticModelVersionId,
    );
    assertContextMatchesTask(sourceTask, compilation);
    const candidate = validateCandidateAgainstContext(sourceTask, compilation);
    let security: AiHtmlSecurityCompilationResult;
    try {
      security = compileSecureAiHtmlAsset(
        candidate,
        sourceTask.candidateFingerprint!,
      );
    } catch (error) {
      if (error instanceof AiHtmlSecurityValidationError) {
        throwSecurityRejected(error.issues);
      }
      throw error;
    }

    return this.dataSource.transaction(async (manager) => {
      const taskRepository = manager.getRepository(AiGenerationTaskEntity);
      const lockedTask = await taskRepository.findOne({
        where: { id: taskId, createdBy: actorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!lockedTask) {
        throw new NotFoundException('AI_GENERATION_TASK_NOT_FOUND');
      }
      const promoted = await findExistingPromotion(manager, taskId, actorId);
      if (promoted) {
        return this.toAssetView(promoted.asset, promoted.version, true);
      }

      assertPromotableTask(lockedTask);
      assertContextMatchesTask(lockedTask, compilation);
      const lockedCandidate = validateCandidateAgainstContext(
        lockedTask,
        compilation,
      );
      const lockedFingerprint = stableFingerprint(lockedCandidate);
      if (
        lockedFingerprint !== lockedTask.candidateFingerprint ||
        lockedFingerprint !== security.bundle.fingerprints.candidate
      ) {
        throw new ConflictException('AI_HTML_ASSET_CANDIDATE_CHANGED');
      }

      const assetRepository = manager.getRepository(AiHtmlAssetEntity);
      const versionRepository = manager.getRepository(AiHtmlAssetVersionEntity);
      const asset = await assetRepository.save(
        assetRepository.create({
          assetName,
          semanticModelId: lockedTask.semanticModelId,
          semanticModelVersionId: lockedTask.semanticModelVersionId,
          status: AiHtmlAssetStatus.EDITABLE,
          currentVersionId: null,
          createdBy: actorId,
          updatedBy: actorId,
        }),
      );
      const version = await versionRepository.save(
        versionRepository.create({
          assetId: asset.id,
          versionNo: 1,
          sourceKind: AiHtmlAssetVersionSourceKind.GENERATION,
          generationTaskId: lockedTask.id,
          localPatchTaskId: null,
          parentVersionId: null,
          semanticModelId: lockedTask.semanticModelId,
          semanticModelVersionId: lockedTask.semanticModelVersionId,
          semanticContentFingerprint: lockedTask.semanticContentFingerprint,
          contextFingerprint: lockedTask.contextFingerprint,
          schemaVersion: security.bundle.schemaVersion,
          securityPolicyVersion: security.bundle.securityPolicyVersion,
          compilerVersion: security.bundle.compilerVersion,
          htmlContent: security.bundle.html,
          stylesContent: security.bundle.styles,
          interactionPlan: security.bundle.interactionPlan,
          trustedRuntime: security.bundle.trustedRuntime,
          manifest: security.bundle.manifest,
          cspManifest: security.bundle.csp,
          fingerprints: security.bundle.fingerprints,
          validationSummary: security.validationSummary,
          diffSummary: {
            schemaVersion: 1,
            sourceKind: AiHtmlAssetVersionSourceKind.GENERATION,
            generationTaskId: lockedTask.id,
          },
          createdBy: actorId,
        }),
      );
      asset.currentVersionId = version.id;
      asset.updatedBy = actorId;
      const savedAsset = await assetRepository.save(asset);
      return this.toAssetView(savedAsset, version, false);
    });
  }

  async getAsset(assetIdInput: string, actorId: string) {
    const current = await this.loadOwnedCurrentAsset(assetIdInput, actorId);
    return this.toAssetView(current.asset, current.version, false);
  }

  async listVersions(assetIdInput: string, actorId: string) {
    const assetId = normalizeId(assetIdInput, 'AI_HTML_ASSET_ID_INVALID');
    const asset = await this.dataSource
      .getRepository(AiHtmlAssetEntity)
      .findOne({ where: { id: assetId, createdBy: actorId } });
    if (!asset) throw new NotFoundException('AI_HTML_ASSET_NOT_FOUND');
    const versions = await this.dataSource
      .getRepository(AiHtmlAssetVersionEntity)
      .find({
        where: { assetId: asset.id, createdBy: actorId },
        order: { versionNo: 'DESC' },
      });
    return {
      schemaVersion: 1,
      assetId: asset.id,
      currentVersionId: asset.currentVersionId,
      versions: versions.map((version) =>
        toVersionSummary(version, asset.currentVersionId),
      ),
    };
  }

  async applyLocalPatchTask(
    assetIdInput: string,
    taskIdInput: string,
    actorId: string,
  ) {
    const assetId = normalizeId(assetIdInput, 'AI_HTML_ASSET_ID_INVALID');
    const taskId = normalizeId(
      taskIdInput,
      'AI_HTML_LOCAL_PATCH_TASK_ID_INVALID',
    );
    return this.dataSource.transaction(async (manager) => {
      const assetRepository = manager.getRepository(AiHtmlAssetEntity);
      const versionRepository = manager.getRepository(
        AiHtmlAssetVersionEntity,
      );
      const taskRepository = manager.getRepository(AiHtmlLocalPatchTaskEntity);
      const asset = await assetRepository.findOne({
        where: { id: assetId, createdBy: actorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!asset) throw new NotFoundException('AI_HTML_ASSET_NOT_FOUND');
      if (asset.status !== AiHtmlAssetStatus.EDITABLE) {
        throw new ConflictException('AI_HTML_ASSET_NOT_EDITABLE');
      }
      const task = await taskRepository.findOne({
        where: { id: taskId, assetId: asset.id, createdBy: actorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!task) {
        throw new NotFoundException('AI_HTML_LOCAL_PATCH_TASK_NOT_FOUND');
      }
      if (
        task.status !== AiHtmlLocalPatchTaskStatus.SUCCEEDED ||
        !task.patchProposal ||
        !task.patchFingerprint
      ) {
        throw new ConflictException('AI_HTML_LOCAL_PATCH_TASK_NOT_APPLICABLE');
      }
      if (!task.patchProposal.impact.applicable) {
        throw new ConflictException('AI_HTML_LOCAL_PATCH_REQUIRES_CONFIRMATION');
      }

      const existing = await versionRepository.findOne({
        where: {
          assetId: asset.id,
          localPatchTaskId: task.id,
          createdBy: actorId,
        },
      });
      if (existing) {
        asset.currentVersionId = existing.id;
        asset.updatedBy = actorId;
        const savedAsset = await assetRepository.save(asset);
        return this.toAssetMutationView(savedAsset, existing, {
          operation: 'apply_local_patch',
          alreadyApplied: true,
          diff: existing.diffSummary,
        });
      }

      if (asset.currentVersionId !== task.assetVersionId) {
        throw new ConflictException('AI_HTML_LOCAL_PATCH_SOURCE_CHANGED');
      }
      const parentVersion = await versionRepository.findOne({
        where: { id: task.assetVersionId, assetId: asset.id },
        lock: { mode: 'pessimistic_read' },
      });
      if (!parentVersion) {
        throw new ConflictException('AI_HTML_LOCAL_PATCH_SOURCE_CHANGED');
      }
      const parentBundle = bundleFromVersion(parentVersion);
      let patched;
      try {
        patched = applyAiHtmlLocalPatchToBundle(
          parentBundle,
          task.patchProposal,
        );
      } catch (error) {
        if (error instanceof AiHtmlLocalPatchApplyError) {
          throw new UnprocessableEntityException(error.code);
        }
        throw error;
      }
      if (patched.diff.patchFingerprint !== task.patchFingerprint) {
        throw new ConflictException('AI_HTML_LOCAL_PATCH_FINGERPRINT_MISMATCH');
      }
      const maxVersion = await versionRepository
        .createQueryBuilder('version')
        .select('MAX(version.versionNo)', 'max')
        .where('version.assetId = :assetId', { assetId: asset.id })
        .getRawOne<{ max: string | number | null }>();
      const nextVersionNo = Number(maxVersion?.max ?? 0) + 1;
      const version = await versionRepository.save(
        versionRepository.create({
          assetId: asset.id,
          versionNo: nextVersionNo,
          sourceKind: AiHtmlAssetVersionSourceKind.LOCAL_PATCH,
          generationTaskId: null,
          localPatchTaskId: task.id,
          parentVersionId: parentVersion.id,
          semanticModelId: parentVersion.semanticModelId,
          semanticModelVersionId: parentVersion.semanticModelVersionId,
          semanticContentFingerprint: parentVersion.semanticContentFingerprint,
          contextFingerprint: parentVersion.contextFingerprint,
          schemaVersion: patched.bundle.schemaVersion,
          securityPolicyVersion: patched.bundle.securityPolicyVersion,
          compilerVersion: patched.bundle.compilerVersion,
          htmlContent: patched.bundle.html,
          stylesContent: patched.bundle.styles,
          interactionPlan: patched.bundle.interactionPlan,
          trustedRuntime: patched.bundle.trustedRuntime,
          manifest: patched.bundle.manifest,
          cspManifest: patched.bundle.csp,
          fingerprints: patched.bundle.fingerprints,
          validationSummary: {
            schemaVersion: 1,
            sourceKind: AiHtmlAssetVersionSourceKind.LOCAL_PATCH,
            parentValidationSummary: parentVersion.validationSummary,
          },
          diffSummary: patched.diff,
          createdBy: actorId,
        }),
      );
      asset.currentVersionId = version.id;
      asset.updatedBy = actorId;
      const savedAsset = await assetRepository.save(asset);
      return this.toAssetMutationView(savedAsset, version, {
        operation: 'apply_local_patch',
        alreadyApplied: false,
        diff: patched.diff,
      });
    });
  }

  async rollbackToVersion(
    assetIdInput: string,
    versionIdInput: string,
    actorId: string,
  ) {
    const assetId = normalizeId(assetIdInput, 'AI_HTML_ASSET_ID_INVALID');
    const versionId = normalizeId(
      versionIdInput,
      'AI_HTML_ASSET_VERSION_ID_INVALID',
    );
    return this.dataSource.transaction(async (manager) => {
      const assetRepository = manager.getRepository(AiHtmlAssetEntity);
      const versionRepository = manager.getRepository(
        AiHtmlAssetVersionEntity,
      );
      const asset = await assetRepository.findOne({
        where: { id: assetId, createdBy: actorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!asset) throw new NotFoundException('AI_HTML_ASSET_NOT_FOUND');
      if (asset.status !== AiHtmlAssetStatus.EDITABLE) {
        throw new ConflictException('AI_HTML_ASSET_NOT_EDITABLE');
      }
      const version = await versionRepository.findOne({
        where: { id: versionId, assetId: asset.id, createdBy: actorId },
      });
      if (!version) {
        throw new NotFoundException('AI_HTML_ASSET_VERSION_NOT_FOUND');
      }
      const validation = validateAiHtmlSecureAssetBundle(bundleFromVersion(version));
      if (!validation.ok) {
        throw new InternalServerErrorException(
          'AI_HTML_ASSET_INTEGRITY_FAILED',
        );
      }
      asset.currentVersionId = version.id;
      asset.updatedBy = actorId;
      const savedAsset = await assetRepository.save(asset);
      return this.toAssetMutationView(savedAsset, version, {
        operation: 'rollback',
        alreadyApplied: false,
        diff: version.diffSummary,
      });
    });
  }

  async loadOwnedCurrentAsset(
    assetIdInput: string,
    actorId: string,
  ): Promise<AiHtmlOwnedCurrentAsset> {
    return this.loadOwnedAssetVersion(assetIdInput, undefined, actorId);
  }

  async loadOwnedAssetVersion(
    assetIdInput: string,
    versionIdInput: string | undefined,
    actorId: string,
  ): Promise<AiHtmlOwnedAssetVersion> {
    const assetId = normalizeId(assetIdInput, 'AI_HTML_ASSET_ID_INVALID');
    const asset = await this.dataSource
      .getRepository(AiHtmlAssetEntity)
      .findOne({ where: { id: assetId, createdBy: actorId } });
    if (!asset) throw new NotFoundException('AI_HTML_ASSET_NOT_FOUND');
    const hasExplicitVersion = versionIdInput !== undefined;
    const versionId = hasExplicitVersion
      ? normalizeId(versionIdInput, 'AI_HTML_ASSET_VERSION_ID_INVALID')
      : asset.currentVersionId;
    if (!versionId) {
      throw new InternalServerErrorException(
        'AI_HTML_ASSET_CURRENT_VERSION_MISSING',
      );
    }
    const version = await this.dataSource
      .getRepository(AiHtmlAssetVersionEntity)
      .findOne({
        where: { id: versionId, assetId: asset.id },
      });
    if (!version) {
      if (hasExplicitVersion) {
        throw new NotFoundException('AI_HTML_ASSET_VERSION_NOT_FOUND');
      }
      throw new InternalServerErrorException(
        'AI_HTML_ASSET_CURRENT_VERSION_MISSING',
      );
    }
    const bundle = bundleFromVersion(version);
    const validation = validateAiHtmlSecureAssetBundle(bundle);
    if (!validation.ok) {
      throw new InternalServerErrorException('AI_HTML_ASSET_INTEGRITY_FAILED');
    }
    return { asset, version, bundle: validation.value };
  }

  private async findExistingPromotion(taskId: string, actorId: string) {
    return findExistingPromotion(this.dataSource.manager, taskId, actorId);
  }

  private toAssetView(
    asset: AiHtmlAssetEntity,
    version: AiHtmlAssetVersionEntity,
    alreadyPromoted: boolean,
  ): Record<string, unknown> {
    const bundle = bundleFromVersion(version);
    const validation = validateAiHtmlSecureAssetBundle(bundle);
    if (!validation.ok) {
      throw new InternalServerErrorException('AI_HTML_ASSET_INTEGRITY_FAILED');
    }
    return {
      id: asset.id,
      assetName: asset.assetName,
      status: asset.status,
      semanticModelId: asset.semanticModelId,
      semanticModelVersionId: asset.semanticModelVersionId,
      currentVersionId: asset.currentVersionId,
      alreadyPromoted,
      createdBy: asset.createdBy,
      createdAt: asset.createdAt,
      updatedAt: asset.updatedAt,
      version: {
        id: version.id,
        versionNo: version.versionNo,
        sourceKind: version.sourceKind,
        generationTaskId: version.generationTaskId,
        localPatchTaskId: version.localPatchTaskId,
        parentVersionId: version.parentVersionId,
        semanticContentFingerprint: version.semanticContentFingerprint,
        contextFingerprint: version.contextFingerprint,
        validationSummary: version.validationSummary,
        diffSummary: version.diffSummary,
        createdAt: version.createdAt,
        bundle: validation.value,
      },
    };
  }

  private toAssetMutationView(
    asset: AiHtmlAssetEntity,
    version: AiHtmlAssetVersionEntity,
    meta: {
      operation: 'apply_local_patch' | 'rollback';
      alreadyApplied: boolean;
      diff: unknown;
    },
  ) {
    return {
      schemaVersion: 1,
      operation: meta.operation,
      alreadyApplied: meta.alreadyApplied,
      asset: this.toAssetView(asset, version, false),
      version: toVersionSummary(version, asset.currentVersionId),
      diff: meta.diff,
    };
  }
}

async function findExistingPromotion(
  manager: EntityManager,
  taskId: string,
  actorId: string,
): Promise<{
  asset: AiHtmlAssetEntity;
  version: AiHtmlAssetVersionEntity;
} | null> {
  const version = await manager
    .getRepository(AiHtmlAssetVersionEntity)
    .findOne({ where: { generationTaskId: taskId, createdBy: actorId } });
  if (!version) return null;
  const asset = await manager.getRepository(AiHtmlAssetEntity).findOne({
    where: { id: version.assetId, createdBy: actorId },
  });
  if (!asset) {
    throw new InternalServerErrorException(
      'AI_HTML_ASSET_OWNER_INTEGRITY_FAILED',
    );
  }
  return { asset, version };
}

function assertPromotableTask(task: AiGenerationTaskEntity): void {
  if (
    task.status !== AiGenerationTaskStatus.SUCCEEDED ||
    !task.candidateBundle ||
    !task.candidateFingerprint
  ) {
    throw new ConflictException('AI_HTML_ASSET_SOURCE_TASK_NOT_PROMOTABLE');
  }
  const validation = validateAiHtmlGenerationCandidateBundle(
    task.candidateBundle,
  );
  if (!validation.ok) throwSecurityRejected(validation.issues);
  if (stableFingerprint(validation.value) !== task.candidateFingerprint) {
    throw new ConflictException('AI_HTML_ASSET_CANDIDATE_FINGERPRINT_MISMATCH');
  }
}

function assertContextMatchesTask(
  task: AiGenerationTaskEntity,
  compilation: AiContextCompilationResult,
): void {
  if (
    task.semanticModelId !== compilation.source.semanticModelId ||
    task.semanticModelVersionId !== compilation.source.semanticModelVersionId ||
    task.semanticModelVersionNo !== compilation.source.semanticModelVersionNo ||
    task.semanticContentFingerprint !==
      compilation.source.semanticContentFingerprint ||
    task.contextFingerprint !== compilation.contextFingerprint
  ) {
    throw new ConflictException('AI_HTML_ASSET_SEMANTIC_CONTEXT_CHANGED');
  }
}

function validateCandidateAgainstContext(
  task: AiGenerationTaskEntity,
  compilation: AiContextCompilationResult,
) {
  const validation = validateAiHtmlGenerationCandidateAgainstContext(
    task.candidateBundle,
    compilation.context,
    semanticModelVersionReference(
      compilation.context.model.code,
      compilation.context.model.versionNo,
    ),
  );
  if (!validation.ok) throwSecurityRejected(validation.issues);
  return validation.value;
}

function bundleFromVersion(
  version: AiHtmlAssetVersionEntity,
): AiHtmlSecureAssetBundle {
  return {
    schemaVersion:
      version.schemaVersion as AiHtmlSecureAssetBundle['schemaVersion'],
    securityPolicyVersion:
      version.securityPolicyVersion as AiHtmlSecureAssetBundle['securityPolicyVersion'],
    compilerVersion:
      version.compilerVersion as AiHtmlSecureAssetBundle['compilerVersion'],
    html: version.htmlContent,
    styles: version.stylesContent,
    interactionPlan: version.interactionPlan,
    trustedRuntime: version.trustedRuntime,
    manifest: version.manifest,
    csp: version.cspManifest,
    fingerprints: version.fingerprints,
  };
}

function toVersionSummary(
  version: AiHtmlAssetVersionEntity,
  currentVersionId: string | null,
) {
  return {
    id: version.id,
    versionNo: version.versionNo,
    sourceKind: version.sourceKind,
    generationTaskId: version.generationTaskId,
    localPatchTaskId: version.localPatchTaskId,
    parentVersionId: version.parentVersionId,
    isCurrent: version.id === currentVersionId,
    bundleFingerprint: version.fingerprints.bundle,
    patchFingerprint:
      typeof version.diffSummary?.patchFingerprint === 'string'
        ? version.diffSummary.patchFingerprint
        : null,
    changedFiles: Array.isArray(version.diffSummary?.changedFiles)
      ? version.diffSummary.changedFiles
      : [],
    changedBlockIds: Array.isArray(version.diffSummary?.changedBlockIds)
      ? version.diffSummary.changedBlockIds
      : [],
    createdAt: version.createdAt,
  };
}

function throwSecurityRejected(issues: AiHtmlContractIssue[]): never {
  throw new UnprocessableEntityException({
    code: 'AI_HTML_ASSET_SECURITY_REJECTED',
    issues: issues.slice(0, 100).map(({ path, code }) => ({ path, code })),
  });
}

function normalizeId(value: string, code: string): string {
  const id = String(value ?? '').trim();
  if (!/^[1-9][0-9]*$/.test(id)) throw new BadRequestException(code);
  return id;
}

function normalizeAssetName(value: string): string {
  const assetName = String(value ?? '')
    .normalize('NFKC')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!assetName || assetName.length > 128 || hasControlCharacter(assetName)) {
    throw new BadRequestException('AI_HTML_ASSET_NAME_INVALID');
  }
  return assetName;
}

function hasControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 0x1f || codePoint === 0x7f;
  });
}
