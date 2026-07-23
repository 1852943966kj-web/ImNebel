import type { AiHtmlLocalPatchProposalDescriptor } from '@sanqingqi/schemas';
import { Column, Entity, Index } from 'typeorm';
import { AiHtmlLocalPatchTaskStatus } from '../../enums/ai-html-asset.enums';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('ai_html_local_patch_task')
@Index('ai_html_patch_asset_created_idx', ['assetId', 'createdAt'])
@Index('ai_html_patch_creator_created_idx', ['createdBy', 'createdAt'])
@Index('ai_html_patch_status_created_idx', ['status', 'createdAt'])
export class AiHtmlLocalPatchTaskEntity extends AppBaseEntity {
  @Column({ name: 'asset_id', type: 'bigint' })
  assetId!: string;

  @Column({ name: 'asset_version_id', type: 'bigint' })
  assetVersionId!: string;

  @Column({ name: 'provider_id', type: 'bigint' })
  providerId!: string;

  @Column({ name: 'provider_config_revision', type: 'bigint' })
  providerConfigRevision!: string;

  @Column({ name: 'model_name', type: 'varchar', length: 128 })
  modelName!: string;

  @Column({ name: 'block_id', type: 'varchar', length: 128 })
  blockId!: string;

  @Column({ name: 'node_id', type: 'varchar', length: 384, nullable: true })
  nodeId!: string | null;

  @Column({ name: 'bundle_fingerprint', type: 'varchar', length: 80 })
  bundleFingerprint!: string;

  @Column({ name: 'edit_index_fingerprint', type: 'varchar', length: 80 })
  editIndexFingerprint!: string;

  @Column({ name: 'context_fingerprint', type: 'varchar', length: 80 })
  contextFingerprint!: string;

  @Column({ name: 'context_byte_length', type: 'int' })
  contextByteLength!: number;

  @Column({ name: 'prompt_fingerprint', type: 'varchar', length: 80 })
  promptFingerprint!: string;

  @Column({ name: 'prompt_length', type: 'int' })
  promptLength!: number;

  @Column({ name: 'template_version', type: 'varchar', length: 64 })
  templateVersion!: string;

  @Column({ type: 'varchar', length: 16 })
  status!: AiHtmlLocalPatchTaskStatus;

  @Column({ name: 'progress_percent', type: 'int', default: 0 })
  progressPercent!: number;

  @Column({ name: 'total_timeout_ms', type: 'int' })
  totalTimeoutMs!: number;

  @Column({ name: 'cancel_requested_at', type: 'timestamp', nullable: true })
  cancelRequestedAt!: Date | null;

  @Column({ name: 'started_at', type: 'timestamp', nullable: true })
  startedAt!: Date | null;

  @Column({ name: 'finished_at', type: 'timestamp', nullable: true })
  finishedAt!: Date | null;

  @Column({ name: 'error_code', type: 'varchar', length: 96, nullable: true })
  errorCode!: string | null;

  @Column({
    name: 'error_category',
    type: 'varchar',
    length: 32,
    nullable: true,
  })
  errorCategory!: string | null;

  @Column({ name: 'error_retryable', type: 'boolean', nullable: true })
  errorRetryable!: boolean | null;

  @Column({
    name: 'provider_request_id',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  providerRequestId!: string | null;

  @Column({
    name: 'finish_reason',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  finishReason!: string | null;

  @Column({ name: 'prompt_tokens', type: 'int', default: 0 })
  promptTokens!: number;

  @Column({ name: 'completion_tokens', type: 'int', default: 0 })
  completionTokens!: number;

  @Column({ name: 'total_tokens', type: 'int', default: 0 })
  totalTokens!: number;

  @Column({ name: 'provider_latency_ms', type: 'int', nullable: true })
  providerLatencyMs!: number | null;

  @Column({ name: 'total_latency_ms', type: 'int', nullable: true })
  totalLatencyMs!: number | null;

  @Column({ name: 'patch_proposal', type: 'jsonb', nullable: true })
  patchProposal!: AiHtmlLocalPatchProposalDescriptor | null;

  @Column({
    name: 'patch_fingerprint',
    type: 'varchar',
    length: 80,
    nullable: true,
  })
  patchFingerprint!: string | null;

  @Column({ name: 'created_by', type: 'bigint' })
  createdBy!: string;
}
