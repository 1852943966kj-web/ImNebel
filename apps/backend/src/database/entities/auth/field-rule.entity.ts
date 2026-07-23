import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('auth_field_rule')
export class FieldRuleEntity extends AppBaseEntity {
  @Column({ name: 'dataset_id', type: 'bigint' })
  datasetId!: string;

  @Index()
  @Column({ name: 'field_code', type: 'varchar', length: 128 })
  fieldCode!: string;

  @Column({ name: 'subject_type', type: 'varchar', length: 32 })
  subjectType!: string;

  @Index()
  @Column({ name: 'subject_id', type: 'varchar', length: 128 })
  subjectId!: string;

  @Column({ name: 'subject_name', type: 'varchar', length: 256, nullable: true })
  subjectName!: string | null;

  @Column({ name: 'subject_secondary_label', type: 'varchar', length: 256, nullable: true })
  subjectSecondaryLabel!: string | null;

  @Column({ name: 'access_type', type: 'varchar', length: 32 })
  accessType!: string;

  @Column({ name: 'mask_pattern', type: 'varchar', length: 128, nullable: true })
  maskPattern!: string | null;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;
}
