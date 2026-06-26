import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('bi_dashboard_version')
export class DashboardVersionEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'dashboard_id', type: 'bigint' })
  dashboardId!: string;

  @Column({ name: 'version_no', type: 'int' })
  versionNo!: number;

  @Column({ name: 'version_note', type: 'varchar', length: 512, nullable: true })
  versionNote!: string | null;

  @Column({ name: 'config_json', type: 'jsonb', default: {} })
  configJson!: Record<string, unknown>;

  @Column({ name: 'is_current', type: 'boolean', default: false })
  isCurrent!: boolean;
}