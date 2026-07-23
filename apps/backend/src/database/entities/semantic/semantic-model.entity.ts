import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('semantic_model')
export class SemanticModelEntity extends AppBaseEntity {
  @Index({ unique: true })
  @Column({ name: 'model_code', type: 'varchar', length: 64 })
  modelCode!: string;

  @Column({ name: 'model_name', type: 'varchar', length: 128 })
  modelName!: string;

  @Column({ type: 'varchar', length: 512, nullable: true })
  description!: string | null;

  @Column({
    type: 'varchar',
    length: 16,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;

  @Column({
    name: 'current_published_version_id',
    type: 'bigint',
    nullable: true,
  })
  currentPublishedVersionId!: string | null;

  @Column({ name: 'created_by', type: 'bigint' })
  createdBy!: string;

  @Column({ name: 'updated_by', type: 'bigint' })
  updatedBy!: string;
}
