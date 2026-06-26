import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('bi_dashboard_tag_rel')
export class DashboardTagRelEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'dashboard_id', type: 'bigint' })
  dashboardId!: string;

  @Index()
  @Column({ name: 'tag_name', type: 'varchar', length: 64 })
  tagName!: string;
}