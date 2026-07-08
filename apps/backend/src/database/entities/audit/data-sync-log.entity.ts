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

  @Column({ name: 'result_status', type: 'varchar', length: 32 })
  resultStatus!: string;

  @Column({ type: 'varchar', length: 512, nullable: true })
  summary!: string | null;
}
