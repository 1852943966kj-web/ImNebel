import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('log_dashboard_publish')
export class DashboardPublishLogEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'dashboard_id', type: 'bigint' })
  dashboardId!: string;

  @Index()
  @Column({ name: 'operator_user_id', type: 'bigint' })
  operatorUserId!: string;

  @Column({ name: 'action_type', type: 'varchar', length: 32 })
  actionType!: string;

  @Column({ name: 'before_snapshot', type: 'jsonb', default: {} })
  beforeSnapshot!: Record<string, unknown>;

  @Column({ name: 'after_snapshot', type: 'jsonb', default: {} })
  afterSnapshot!: Record<string, unknown>;

  @Column({ name: 'result_status', type: 'varchar', length: 32 })
  resultStatus!: string;
}