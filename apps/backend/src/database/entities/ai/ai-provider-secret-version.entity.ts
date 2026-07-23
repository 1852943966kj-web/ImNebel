import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { AiProviderSecretStatus } from '../../enums/ai-provider.enums';

@Entity('ai_provider_secret_version')
@Index(['providerId', 'versionNo'], { unique: true })
@Index('ai_provider_secret_provider_id_id_uq', ['providerId', 'id'], { unique: true })
@Index('ai_provider_active_secret_idx', ['providerId'], {
  unique: true,
  where: "status = 'active'",
})
export class AiProviderSecretVersionEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'provider_id', type: 'bigint' })
  providerId!: string;

  @Column({ name: 'version_no', type: 'int' })
  versionNo!: number;

  @Column({ name: 'secret_payload', type: 'jsonb' })
  secretPayload!: Record<string, unknown>;

  @Column({
    type: 'varchar',
    length: 16,
    default: AiProviderSecretStatus.ACTIVE,
  })
  status!: AiProviderSecretStatus;

  @Column({ name: 'created_by', type: 'bigint' })
  createdBy!: string;

  @Column({ name: 'activated_at', type: 'timestamp' })
  activatedAt!: Date;

  @Column({ name: 'retired_at', type: 'timestamp', nullable: true })
  retiredAt!: Date | null;
}
