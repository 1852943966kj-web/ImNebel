import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('log_operation')
export class OperationLogEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'operator_user_id', type: 'bigint' })
  operatorUserId!: string;

  @Column({ name: 'operator_user_name', type: 'varchar', length: 128, nullable: true })
  operatorUserName!: string | null;

  @Column({ name: 'module_code', type: 'varchar', length: 64 })
  moduleCode!: string;

  @Column({ name: 'module_name', type: 'varchar', length: 128, nullable: true })
  moduleName!: string | null;

  @Column({ name: 'action_code', type: 'varchar', length: 64 })
  actionCode!: string;

  @Column({ name: 'action_name', type: 'varchar', length: 128, nullable: true })
  actionName!: string | null;

  @Column({ name: 'object_type', type: 'varchar', length: 64 })
  objectType!: string;

  @Column({ name: 'object_id', type: 'varchar', length: 128, nullable: true })
  objectId!: string | null;

  @Column({ name: 'object_name', type: 'varchar', length: 256, nullable: true })
  objectName!: string | null;

  @Column({ name: 'result_status', type: 'varchar', length: 32 })
  resultStatus!: string;

  @Column({ name: 'source_ip', type: 'varchar', length: 64, nullable: true })
  sourceIp!: string | null;

  @Column({ name: 'failure_reason', type: 'varchar', length: 512, nullable: true })
  failureReason!: string | null;

  @Column({ name: 'request_id', type: 'varchar', length: 128, nullable: true })
  requestId!: string | null;

  @Column({ name: 'request_snapshot', type: 'jsonb', default: {} })
  requestSnapshot!: Record<string, unknown>;
}
