import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('dataset_revision')
@Index(['datasetId'], { unique: true })
export class DatasetRevisionEntity extends AppBaseEntity {
  @Column({ name: 'dataset_id', type: 'bigint' }) datasetId!: string;
  @Column({ name: 'data_revision', type: 'bigint', default: '0' }) dataRevision!: string;
}
