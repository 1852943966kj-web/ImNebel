import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { SyncTaskStatus } from '../../enums/common.enums';

@Entity('data_sync_task')
export class SyncTaskEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'source_id', type: 'bigint' })
  sourceId!: string;

  @Column({ name: 'dataset_id', type: 'bigint', nullable: true })
  datasetId!: string | null;

  @Column({ name: 'task_type', type: 'varchar', length: 32 })
  taskType!: string;

  @Column({ name: 'trigger_type', type: 'varchar', length: 32 })
  triggerType!: string;

  @Index()
  @Column({ name: 'operator_user_id', type: 'bigint', nullable: true })
  operatorUserId!: string | null;

  @Column({
    type: 'enum',
    enum: SyncTaskStatus,
    default: SyncTaskStatus.RUNNING,
  })
  status!: SyncTaskStatus;

  @Column({ name: 'started_at', type: 'timestamp', nullable: true })
  startedAt!: Date | null;

  @Column({ name: 'ended_at', type: 'timestamp', nullable: true })
  endedAt!: Date | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage!: string | null;

  @Column({ name: 'progress_message', type: 'varchar', length: 512, nullable: true })
  progressMessage!: string | null;
}
