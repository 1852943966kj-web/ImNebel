import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type {
  AiHtmlArtifactManifest,
  AiHtmlCspResourceManifest,
  AiHtmlInteractionPlan,
  AiHtmlSecureAssetFingerprints,
} from '@sanqingqi/schemas';
import { AiHtmlAssetVersionSourceKind } from '../../enums/ai-html-asset.enums';

@Entity('ai_html_asset_version')
@Index(['assetId', 'versionNo'], { unique: true })
@Index('ai_html_asset_version_asset_id_id_uq', ['assetId', 'id'], { unique: true })
@Index('ai_html_asset_version_generation_task_uq', ['generationTaskId'], {
  unique: true,
  where: 'generation_task_id IS NOT NULL',
})
@Index('ai_html_asset_version_local_patch_uq', ['localPatchTaskId'], {
  unique: true,
  where: 'local_patch_task_id IS NOT NULL',
})
export class AiHtmlAssetVersionEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'asset_id', type: 'bigint' })
  assetId!: string;

  @Column({ name: 'version_no', type: 'int' })
  versionNo!: number;

  @Column({ name: 'source_kind', type: 'varchar', length: 24 })
  sourceKind!: AiHtmlAssetVersionSourceKind;

  @Column({ name: 'generation_task_id', type: 'bigint', nullable: true })
  generationTaskId!: string | null;

  @Column({ name: 'local_patch_task_id', type: 'bigint', nullable: true })
  localPatchTaskId!: string | null;

  @Column({ name: 'parent_version_id', type: 'bigint', nullable: true })
  parentVersionId!: string | null;

  @Column({ name: 'semantic_model_id', type: 'bigint' })
  semanticModelId!: string;

  @Column({ name: 'semantic_model_version_id', type: 'bigint' })
  semanticModelVersionId!: string;

  @Column({
    name: 'semantic_content_fingerprint',
    type: 'varchar',
    length: 80,
  })
  semanticContentFingerprint!: string;

  @Column({ name: 'context_fingerprint', type: 'varchar', length: 80 })
  contextFingerprint!: string;

  @Column({ name: 'schema_version', type: 'int' })
  schemaVersion!: number;

  @Column({ name: 'security_policy_version', type: 'varchar', length: 64 })
  securityPolicyVersion!: string;

  @Column({ name: 'compiler_version', type: 'varchar', length: 64 })
  compilerVersion!: string;

  @Column({ name: 'html_content', type: 'text' })
  htmlContent!: string;

  @Column({ name: 'styles_content', type: 'text' })
  stylesContent!: string;

  @Column({ name: 'interaction_plan', type: 'jsonb' })
  interactionPlan!: AiHtmlInteractionPlan;

  @Column({ name: 'trusted_runtime', type: 'text' })
  trustedRuntime!: string;

  @Column({ type: 'jsonb' })
  manifest!: AiHtmlArtifactManifest;

  @Column({ name: 'csp_manifest', type: 'jsonb' })
  cspManifest!: AiHtmlCspResourceManifest;

  @Column({ name: 'fingerprints', type: 'jsonb' })
  fingerprints!: AiHtmlSecureAssetFingerprints;

  @Column({ name: 'validation_summary', type: 'jsonb' })
  validationSummary!: Record<string, unknown>;

  @Column({ name: 'diff_summary', type: 'jsonb' })
  diffSummary!: Record<string, unknown>;

  @Column({ name: 'created_by', type: 'bigint' })
  createdBy!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;
}
