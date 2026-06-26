import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { SyncTaskStatus } from '../../enums/common.enums';

@Entity('user_dashboard_export_record')
export class DashboardExportRecordEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Index()
  @Column({ name: 'dashboard_id', type: 'bigint' })
  dashboardId!: string;

  @Column({ name: 'export_type', type: 'varchar', length: 32 })
  exportType!: string;

  @Column({ name: 'export_scope', type: 'jsonb', default: {} })
  exportScope!: Record<string, unknown>;

  @Column({ name: 'file_name', type: 'varchar', length: 256, nullable: true })
  fileName!: string | null;

  @Column({
    type: 'enum',
    enum: SyncTaskStatus,
    default: SyncTaskStatus.RUNNING,
  })
  status!: SyncTaskStatus;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage!: string | null;
}