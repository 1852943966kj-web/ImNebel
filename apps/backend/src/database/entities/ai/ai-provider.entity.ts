import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import {
  AiProviderAuthType,
  AiProviderHealthStatus,
  AiProviderStatus,
  AiProviderType,
} from '../../enums/ai-provider.enums';

@Entity('ai_provider')
@Index('ai_provider_single_default_idx', ['isDefault'], {
  unique: true,
  where: 'is_default = true',
})
export class AiProviderEntity extends AppBaseEntity {
  @Index({ unique: true })
  @Column({ name: 'provider_code', type: 'varchar', length: 64 })
  providerCode!: string;

  @Column({ name: 'provider_name', type: 'varchar', length: 128 })
  providerName!: string;

  @Column({ type: 'varchar', length: 512, nullable: true })
  description!: string | null;

  @Column({ name: 'provider_type', type: 'varchar', length: 32 })
  providerType!: AiProviderType;

  @Column({ name: 'base_url', type: 'varchar', length: 2048 })
  baseUrl!: string;

  @Column({
    name: 'api_path',
    type: 'varchar',
    length: 512,
    default: '/chat/completions',
  })
  apiPath!: string;

  @Column({ name: 'default_model', type: 'varchar', length: 128 })
  defaultModel!: string;

  @Column({
    name: 'auth_type',
    type: 'varchar',
    length: 32,
    default: AiProviderAuthType.BEARER,
  })
  authType!: AiProviderAuthType;

  @Column({
    name: 'auth_header_name',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  authHeaderName!: string | null;

  @Column({
    name: 'custom_headers',
    type: 'jsonb',
    default: () => "'{}'::jsonb",
  })
  customHeaders!: Record<string, string>;

  @Column({ type: 'varchar', length: 16, default: AiProviderStatus.INACTIVE })
  status!: AiProviderStatus;

  @Column({
    name: 'health_status',
    type: 'varchar',
    length: 16,
    default: AiProviderHealthStatus.UNTESTED,
  })
  healthStatus!: AiProviderHealthStatus;

  @Column({ name: 'is_default', type: 'boolean', default: false })
  isDefault!: boolean;

  @Column({ name: 'current_secret_version_id', type: 'bigint', nullable: true })
  currentSecretVersionId!: string | null;

  @Column({ name: 'config_revision', type: 'bigint', default: '1' })
  configRevision!: string;

  @Column({ name: 'request_timeout_ms', type: 'int', default: 30000 })
  requestTimeoutMs!: number;

  @Column({ name: 'max_response_bytes', type: 'int', default: 8388608 })
  maxResponseBytes!: number;

  @Column({ name: 'requests_per_minute', type: 'int', default: 60 })
  requestsPerMinute!: number;

  @Column({ name: 'max_concurrency', type: 'int', default: 4 })
  maxConcurrency!: number;

  @Column({ type: 'double precision', default: 0.2 })
  temperature!: number;

  @Column({ name: 'max_output_tokens', type: 'int', default: 8192 })
  maxOutputTokens!: number;

  @Column({ name: 'last_health_checked_at', type: 'timestamp', nullable: true })
  lastHealthCheckedAt!: Date | null;

  @Column({ name: 'last_health_latency_ms', type: 'int', nullable: true })
  lastHealthLatencyMs!: number | null;

  @Column({ name: 'created_by', type: 'bigint' })
  createdBy!: string;

  @Column({ name: 'updated_by', type: 'bigint' })
  updatedBy!: string;
}
