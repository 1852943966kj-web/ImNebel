import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { AiProviderHealthStatus } from '../../enums/ai-provider.enums';

@Entity('ai_provider_health_log')
@Index('ai_provider_health_created_idx', ['providerId', 'createdAt'])
export class AiProviderHealthLogEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'provider_id', type: 'bigint' })
  providerId!: string;

  @Column({ name: 'secret_version_id', type: 'bigint' })
  secretVersionId!: string;

  @Column({ name: 'config_revision', type: 'bigint' })
  configRevision!: string;

  @Column({ name: 'health_status', type: 'varchar', length: 16 })
  healthStatus!: Exclude<
    AiProviderHealthStatus,
    AiProviderHealthStatus.UNTESTED
  >;

  @Column({ name: 'error_code', type: 'varchar', length: 64, nullable: true })
  errorCode!: string | null;

  @Column({ name: 'http_status', type: 'int', nullable: true })
  httpStatus!: number | null;

  @Column({ name: 'latency_ms', type: 'int' })
  latencyMs!: number;

  @Column({
    name: 'diagnostic_json',
    type: 'jsonb',
    default: () => "'{}'::jsonb",
  })
  diagnosticJson!: Record<string, unknown>;

  @Column({ name: 'checked_by', type: 'bigint', nullable: true })
  checkedBy!: string | null;

  @Column({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;
}
