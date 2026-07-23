import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('dashboard_change_journal')
@Index(['dashboardId', 'journalRevision'], { unique: true })
export class DashboardChangeJournalEntity extends AppBaseEntity {
  @Column({ name: 'dashboard_id', type: 'bigint' }) dashboardId!: string;
  @Column({ name: 'journal_revision', type: 'bigint' }) journalRevision!: string;
  @Column({ name: 'component_id', type: 'varchar', length: 128, nullable: true }) componentId!: string | null;
  @Column({ type: 'varchar', length: 64 }) kind!: string;
  @Column({ name: 'definition_changed', type: 'boolean', default: false }) definitionChanged!: boolean;
  @Column({ name: 'data_changed', type: 'boolean', default: false }) dataChanged!: boolean;
  @Column({ type: 'boolean', default: false }) removed!: boolean;
  @Column({ name: 'requires_config_reload', type: 'boolean', default: false }) requiresConfigReload!: boolean;
  @Column({ type: 'jsonb', default: {} }) payload!: Record<string, unknown>;
}
