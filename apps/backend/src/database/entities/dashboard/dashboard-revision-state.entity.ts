import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('dashboard_revision_state')
@Index(['dashboardId'], { unique: true })
export class DashboardRevisionStateEntity extends AppBaseEntity {
  @Column({ name: 'dashboard_id', type: 'bigint' }) dashboardId!: string;
  @Column({ name: 'config_revision', type: 'bigint', default: '1' }) configRevision!: string;
  @Column({ name: 'journal_revision', type: 'bigint', default: '0' }) journalRevision!: string;
  @Column({ name: 'journal_floor_revision', type: 'bigint', default: '0' }) journalFloorRevision!: string;
  @Column({ name: 'analysis_set_fingerprint', type: 'varchar', length: 128, default: '' }) analysisSetFingerprint!: string;
  @Column({ name: 'data_revision', type: 'bigint', default: '0' }) dataRevision!: string;
}
