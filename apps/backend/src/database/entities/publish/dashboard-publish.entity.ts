import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { DashboardStatus } from '../../enums/common.enums';

@Entity('pub_dashboard_publish')
export class DashboardPublishEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'dashboard_id', type: 'bigint' })
  dashboardId!: string;

  @Column({ name: 'active_publish_revision', type: 'bigint', nullable: true })
  activePublishRevision!: string | null;

  @Column({ name: 'catalog_id', type: 'bigint', nullable: true })
  catalogId!: string | null;

  @Column({ name: 'category_id', type: 'bigint', nullable: true })
  categoryId!: string | null;

  @Column({
    name: 'publish_status',
    type: 'enum',
    enum: DashboardStatus,
    default: DashboardStatus.DRAFT,
  })
  publishStatus!: DashboardStatus;

  @Column({ name: 'published_at', type: 'timestamp', nullable: true })
  publishedAt!: Date | null;

  @Column({ name: 'is_home_recommend', type: 'boolean', default: false })
  isHomeRecommend!: boolean;

  @Column({ name: 'sort_weight', type: 'int', default: 0 })
  sortWeight!: number;

  @Column({ name: 'allow_export', type: 'boolean', default: false })
  allowExport!: boolean;

  @Column({ name: 'inherit_data_rule', type: 'boolean', default: true })
  inheritDataRule!: boolean;

  @Column({ name: 'allow_cross_dept', type: 'boolean', default: false })
  allowCrossDept!: boolean;
}
