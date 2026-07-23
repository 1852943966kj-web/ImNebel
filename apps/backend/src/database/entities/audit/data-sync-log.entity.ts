import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('log_data_sync')
export class DataSyncLogEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'source_id', type: 'bigint' })
  sourceId!: string;

  @Column({ name: 'dataset_id', type: 'bigint', nullable: true })
  datasetId!: string | null;

  @Column({ name: 'task_id', type: 'bigint', nullable: true })
  taskId!: string | null;

  @Index()
  @Column({ name: 'operator_user_id', type: 'bigint', nullable: true })
  operatorUserId!: string | null;

  @Column({ name: 'operator_user_name', type: 'varchar', length: 128, nullable: true })
  operatorUserName!: string | null;

  @Column({ name: 'action_code', type: 'varchar', length: 64, default: 'sync' })
  actionCode!: string;

  @Column({ name: 'action_name', type: 'varchar', length: 128, nullable: true })
  actionName!: string | null;

  @Column({ name: 'target_name', type: 'varchar', length: 256, nullable: true })
  targetName!: string | null;

  @Column({ name: 'result_status', type: 'varchar', length: 32 })
  resultStatus!: string;

  @Column({ name: 'source_ip', type: 'varchar', length: 64, nullable: true })
  sourceIp!: string | null;

  @Column({ name: 'failure_reason', type: 'varchar', length: 512, nullable: true })
  failureReason!: string | null;

  @Column({ name: 'request_id', type: 'varchar', length: 128, nullable: true })
  requestId!: string | null;

  @Column({ type: 'varchar', length: 512, nullable: true })
  summary!: string | null;

  @Column({ name: 'detail_snapshot', type: 'jsonb', default: {} })
  detailSnapshot!: Record<string, unknown>;
}
