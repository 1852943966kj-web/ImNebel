import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('log_operation')
export class OperationLogEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'operator_user_id', type: 'bigint' })
  operatorUserId!: string;

  @Column({ name: 'module_code', type: 'varchar', length: 64 })
  moduleCode!: string;

  @Column({ name: 'action_code', type: 'varchar', length: 64 })
  actionCode!: string;

  @Column({ name: 'object_type', type: 'varchar', length: 64 })
  objectType!: string;

  @Column({ name: 'object_id', type: 'varchar', length: 128, nullable: true })
  objectId!: string | null;

  @Column({ name: 'object_name', type: 'varchar', length: 256, nullable: true })
  objectName!: string | null;

  @Column({ name: 'result_status', type: 'varchar', length: 32 })
  resultStatus!: string;

  @Column({ name: 'request_snapshot', type: 'jsonb', default: {} })
  requestSnapshot!: Record<string, unknown>;
}