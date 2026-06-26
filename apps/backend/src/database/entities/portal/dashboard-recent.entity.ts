import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('user_dashboard_recent')
@Index(['userId', 'dashboardId'], { unique: true })
export class DashboardRecentEntity extends AppBaseEntity {
  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Column({ name: 'dashboard_id', type: 'bigint' })
  dashboardId!: string;

  @Column({ name: 'last_viewed_at', type: 'timestamp' })
  lastViewedAt!: Date;

  @Column({ name: 'last_filter_snapshot', type: 'jsonb', default: {} })
  lastFilterSnapshot!: Record<string, unknown>;

  @Column({ name: 'view_count', type: 'int', default: 0 })
  viewCount!: number;
}