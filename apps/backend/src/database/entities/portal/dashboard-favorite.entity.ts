import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('user_dashboard_favorite')
@Index(['userId', 'dashboardId'], { unique: true })
export class DashboardFavoriteEntity extends AppBaseEntity {
  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Column({ name: 'dashboard_id', type: 'bigint' })
  dashboardId!: string;
}