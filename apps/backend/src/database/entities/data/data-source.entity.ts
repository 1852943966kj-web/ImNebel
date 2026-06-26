import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('data_source')
export class DataSourceEntity extends AppBaseEntity {
  @Index({ unique: true })
  @Column({ name: 'source_code', type: 'varchar', length: 64 })
  sourceCode!: string;

  @Column({ name: 'source_name', type: 'varchar', length: 128 })
  sourceName!: string;

  @Column({ name: 'source_type', type: 'varchar', length: 32 })
  sourceType!: string;

  @Column({ name: 'connection_mode', type: 'varchar', length: 32 })
  connectionMode!: string;

  @Column({ name: 'config_json', type: 'jsonb', default: {} })
  configJson!: Record<string, unknown>;

  @Column({ name: 'sync_mode', type: 'varchar', length: 32, default: 'manual' })
  syncMode!: string;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;

  @Column({ name: 'last_sync_at', type: 'timestamp', nullable: true })
  lastSyncAt!: Date | null;
}