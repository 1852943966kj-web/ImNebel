import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('log_permission_change')
export class PermissionChangeLogEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'operator_user_id', type: 'bigint' })
  operatorUserId!: string;

  @Column({ name: 'change_type', type: 'varchar', length: 64 })
  changeType!: string;

  @Column({ name: 'target_type', type: 'varchar', length: 64 })
  targetType!: string;

  @Column({ name: 'target_id', type: 'varchar', length: 128 })
  targetId!: string;

  @Column({ name: 'before_snapshot', type: 'jsonb', default: {} })
  beforeSnapshot!: Record<string, unknown>;

  @Column({ name: 'after_snapshot', type: 'jsonb', default: {} })
  afterSnapshot!: Record<string, unknown>;
}