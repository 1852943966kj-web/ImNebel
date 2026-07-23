import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('auth_data_rule')
export class DataRuleEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'dataset_id', type: 'bigint' })
  datasetId!: string;

  @Column({ name: 'subject_type', type: 'varchar', length: 32 })
  subjectType!: string;

  @Index()
  @Column({ name: 'subject_id', type: 'varchar', length: 128 })
  subjectId!: string;

  @Column({ name: 'subject_name', type: 'varchar', length: 256, nullable: true })
  subjectName!: string | null;

  @Column({ name: 'subject_secondary_label', type: 'varchar', length: 256, nullable: true })
  subjectSecondaryLabel!: string | null;

  @Index()
  @Column({ name: 'field_code', type: 'varchar', length: 128 })
  fieldCode!: string;

  @Column({ type: 'varchar', length: 32 })
  operator!: string;

  @Column({ name: 'rule_value', type: 'jsonb' })
  ruleValue!: Record<string, unknown>;

  @Column({ type: 'int', default: 0 })
  priority!: number;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;
}
