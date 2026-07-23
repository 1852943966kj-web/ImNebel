import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('semantic_model_field')
@Index(['versionId', 'fieldCode'], { unique: true })
@Index(['tableId', 'physicalFieldName'], { unique: true })
export class SemanticModelFieldEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'version_id', type: 'bigint' })
  versionId!: string;

  @Index()
  @Column({ name: 'table_id', type: 'bigint' })
  tableId!: string;

  @Column({ name: 'field_code', type: 'varchar', length: 128 })
  fieldCode!: string;

  @Column({ name: 'field_name', type: 'varchar', length: 128 })
  fieldName!: string;

  @Column({ name: 'physical_field_name', type: 'varchar', length: 128 })
  physicalFieldName!: string;

  @Column({ name: 'data_type', type: 'varchar', length: 64 })
  dataType!: string;

  @Column({ name: 'semantic_role', type: 'varchar', length: 16 })
  semanticRole!: 'dimension' | 'measure' | 'attribute';

  @Column({ name: 'is_visible', type: 'boolean', default: true })
  isVisible!: boolean;

  @Column({ name: 'is_nullable', type: 'boolean', default: true })
  isNullable!: boolean;

  @Column({ name: 'is_primary_key', type: 'boolean', default: false })
  isPrimaryKey!: boolean;

  @Column({ name: 'is_rls_candidate', type: 'boolean', default: false })
  isRlsCandidate!: boolean;

  @Column({
    name: 'sensitive_tag',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  sensitiveTag!: string | null;

  @Column({
    name: 'default_aggregation',
    type: 'varchar',
    length: 32,
    nullable: true,
  })
  defaultAggregation!: string | null;

  @Column({
    name: 'display_format',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  displayFormat!: string | null;

  @Column({ type: 'varchar', length: 512, nullable: true })
  description!: string | null;

  @Column({ name: 'sort_no', type: 'int', default: 0 })
  sortNo!: number;
}
