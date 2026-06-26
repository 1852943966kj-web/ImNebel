import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('data_computed_field')
export class ComputedFieldEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'dataset_id', type: 'bigint' })
  datasetId!: string;

  @Column({ name: 'field_code', type: 'varchar', length: 128 })
  fieldCode!: string;

  @Column({ name: 'field_name', type: 'varchar', length: 128 })
  fieldName!: string;

  @Column({ name: 'formula_expr', type: 'text' })
  formulaExpr!: string;

  @Column({ name: 'return_type', type: 'varchar', length: 32 })
  returnType!: string;

  @Column({ type: 'varchar', length: 512, nullable: true })
  description!: string | null;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;
}