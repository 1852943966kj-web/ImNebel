import { Column, Entity, Index } from 'typeorm';
import type { AiHtmlGenerationCandidateBundle } from '@sanqingqi/schemas';
import { AiGenerationTaskStatus } from '../../enums/ai-generation.enums';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('ai_generation_task')
@Index('ai_generation_task_status_created_idx', ['status', 'createdAt'])
@Index('ai_generation_task_semantic_created_idx', [
  'semanticModelVersionId',
  'createdAt',
])
export class AiGenerationTaskEntity extends AppBaseEntity {
  @Column({ name: 'provider_id', type: 'bigint' })
  providerId!: string;

  @Column({ name: 'provider_type', type: 'varchar', length: 32 })
  providerType!: string;

  @Column({ name: 'provider_config_revision', type: 'bigint' })
  providerConfigRevision!: string;

  @Column({ name: 'model_name', type: 'varchar', length: 128 })
  modelName!: string;

  @Column({ name: 'semantic_model_id', type: 'bigint' })
  semanticModelId!: string;

  @Column({ name: 'semantic_model_version_id', type: 'bigint' })
  semanticModelVersionId!: string;

  @Column({ name: 'semantic_model_version_no', type: 'int' })
  semanticModelVersionNo!: number;

  @Column({
    name: 'semantic_content_fingerprint',
    type: 'varchar',
    length: 80,
  })
  semanticContentFingerprint!: string;

  @Column({ name: 'context_fingerprint', type: 'varchar', length: 80 })
  contextFingerprint!: string;

  @Column({ name: 'context_byte_length', type: 'int' })
  contextByteLength!: number;

  @Column({ name: 'prompt_fingerprint', type: 'varchar', length: 80 })
  promptFingerprint!: string;

  @Column({ name: 'prompt_length', type: 'int' })
  promptLength!: number;

  @Column({ name: 'template_version', type: 'varchar', length: 32 })
  templateVersion!: string;

  @Column({ type: 'varchar', length: 16 })
  status!: AiGenerationTaskStatus;

  @Column({ name: 'progress_percent', type: 'int', default: 0 })
  progressPercent!: number;

  @Column({ name: 'attempt_count', type: 'int', default: 0 })
  attemptCount!: number;

  @Column({ name: 'max_attempts', type: 'int', default: 3 })
  maxAttempts!: number;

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

  @Column({ name: 'candidate_bundle', type: 'jsonb', nullable: true })
  candidateBundle!: AiHtmlGenerationCandidateBundle | null;

  @Column({
    name: 'candidate_fingerprint',
    type: 'varchar',
    length: 80,
    nullable: true,
  })
  candidateFingerprint!: string | null;

  @Column({ name: 'created_by', type: 'bigint' })
  createdBy!: string;

  @Column({ name: 'retry_of_task_id', type: 'bigint', nullable: true })
  retryOfTaskId!: string | null;
}
