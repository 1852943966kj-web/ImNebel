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

  @Column({ name: 'operator_user_name', type: 'varchar', length: 128, nullable: true })
  operatorUserName!: string | null;

  @Column({ name: 'action_type', type: 'varchar', length: 32 })
  actionType!: string;

  @Column({ name: 'action_name', type: 'varchar', length: 128, nullable: true })
  actionName!: string | null;

  @Column({ name: 'target_name', type: 'varchar', length: 256, nullable: true })
  targetName!: string | null;

  @Column({ name: 'before_snapshot', type: 'jsonb', default: {} })
  beforeSnapshot!: Record<string, unknown>;

  @Column({ name: 'after_snapshot', type: 'jsonb', default: {} })
  afterSnapshot!: Record<string, unknown>;

  @Column({ name: 'result_status', type: 'varchar', length: 32 })
  resultStatus!: string;

  @Column({ name: 'source_ip', type: 'varchar', length: 64, nullable: true })
  sourceIp!: string | null;

  @Column({ name: 'failure_reason', type: 'varchar', length: 512, nullable: true })
  failureReason!: string | null;

  @Column({ name: 'request_id', type: 'varchar', length: 128, nullable: true })
  requestId!: string | null;
}
