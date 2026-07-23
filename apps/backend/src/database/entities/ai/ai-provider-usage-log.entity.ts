import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { AiProviderRequestStatus } from '../../enums/ai-provider.enums';

@Entity('ai_provider_usage_log')
@Index('ai_provider_usage_created_idx', ['providerId', 'createdAt'])
export class AiProviderUsageLogEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'provider_id', type: 'bigint' })
  providerId!: string;

  @Column({ name: 'secret_version_id', type: 'bigint' })
  secretVersionId!: string;

  @Column({ name: 'config_revision', type: 'bigint' })
  configRevision!: string;

  @Index({ unique: true })
  @Column({ name: 'request_id', type: 'varchar', length: 64 })
  requestId!: string;

  @Column({ type: 'varchar', length: 32 })
  operation!: string;

  @Column({ name: 'model_name', type: 'varchar', length: 128 })
  modelName!: string;

  @Column({ name: 'request_status', type: 'varchar', length: 16 })
  requestStatus!: AiProviderRequestStatus;

  @Column({ name: 'http_status', type: 'int', nullable: true })
  httpStatus!: number | null;

  @Column({ name: 'error_code', type: 'varchar', length: 64, nullable: true })
  errorCode!: string | null;

  @Column({ name: 'prompt_tokens', type: 'int', default: 0 })
  promptTokens!: number;

  @Column({ name: 'completion_tokens', type: 'int', default: 0 })
  completionTokens!: number;

  @Column({ name: 'total_tokens', type: 'int', default: 0 })
  totalTokens!: number;

  @Column({ name: 'latency_ms', type: 'int' })
  latencyMs!: number;

  @Column({ name: 'actor_id', type: 'bigint', nullable: true })
  actorId!: string | null;

  @Column({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;
}
