import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('log_permission_change')
export class PermissionChangeLogEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'operator_user_id', type: 'bigint' })
  operatorUserId!: string;

  @Column({ name: 'operator_user_name', type: 'varchar', length: 128, nullable: true })
  operatorUserName!: string | null;

  @Column({ name: 'change_type', type: 'varchar', length: 64 })
  changeType!: string;

  @Column({ name: 'action_name', type: 'varchar', length: 128, nullable: true })
  actionName!: string | null;

  @Column({ name: 'target_type', type: 'varchar', length: 64 })
  targetType!: string;

  @Column({ name: 'target_id', type: 'varchar', length: 128 })
  targetId!: string;

  @Column({ name: 'target_name', type: 'varchar', length: 256, nullable: true })
  targetName!: string | null;

  @Column({ name: 'before_snapshot', type: 'jsonb', default: {} })
  beforeSnapshot!: Record<string, unknown>;

  @Column({ name: 'after_snapshot', type: 'jsonb', default: {} })
  afterSnapshot!: Record<string, unknown>;

  @Column({ name: 'source_ip', type: 'varchar', length: 64, nullable: true })
  sourceIp!: string | null;

  @Column({ name: 'result_status', type: 'varchar', length: 32, default: 'success' })
  resultStatus!: string;

  @Column({ name: 'failure_reason', type: 'varchar', length: 512, nullable: true })
  failureReason!: string | null;

  @Column({ name: 'request_id', type: 'varchar', length: 128, nullable: true })
  requestId!: string | null;
}
