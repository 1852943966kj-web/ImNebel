import { Column, Entity } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('data_field_mapping')
export class FieldMappingEntity extends AppBaseEntity {
  @Column({ name: 'dataset_id', type: 'bigint' })
  datasetId!: string;

  @Column({ name: 'physical_field_name', type: 'varchar', length: 128 })
  physicalFieldName!: string;

  @Column({ name: 'standard_field_code', type: 'varchar', length: 128 })
  standardFieldCode!: string;

  @Column({ name: 'standard_field_name', type: 'varchar', length: 128 })
  standardFieldName!: string;

  @Column({ name: 'mapping_note', type: 'varchar', length: 512, nullable: true })
  mappingNote!: string | null;
}