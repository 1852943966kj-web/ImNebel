import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('data_dataset_field')
export class DatasetFieldEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'dataset_id', type: 'bigint' })
  datasetId!: string;

  @Column({ name: 'physical_field_name', type: 'varchar', length: 128 })
  physicalFieldName!: string;

  @Index()
  @Column({ name: 'business_field_code', type: 'varchar', length: 128 })
  businessFieldCode!: string;

  @Column({ name: 'business_field_name', type: 'varchar', length: 128 })
  businessFieldName!: string;

  @Column({ name: 'field_type', type: 'varchar', length: 32 })
  fieldType!: string;

  @Column({ name: 'source_table_name', type: 'varchar', length: 128, nullable: true })
  sourceTableName!: string | null;

  @Column({ name: 'is_filterable', type: 'boolean', default: false })
  isFilterable!: boolean;

  @Column({ name: 'is_groupable', type: 'boolean', default: false })
  isGroupable!: boolean;

  @Column({ name: 'is_aggregatable', type: 'boolean', default: false })
  isAggregatable!: boolean;

  @Column({ name: 'default_agg_type', type: 'varchar', length: 32, nullable: true })
  defaultAggType!: string | null;

  @Column({ name: 'display_format', type: 'varchar', length: 64, nullable: true })
  displayFormat!: string | null;

  @Column({ name: 'number_format', type: 'varchar', length: 64, nullable: true })
  numberFormat!: string | null;

  @Column({ name: 'is_hidden', type: 'boolean', default: false })
  isHidden!: boolean;

  @Column({ name: 'sort_no', type: 'int', default: 0 })
  sortNo!: number;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;
}
