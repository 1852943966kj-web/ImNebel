import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('semantic_model_table')
@Index(['versionId', 'tableCode'], { unique: true })
@Index(['versionId', 'tableAlias'], { unique: true })
@Index('semantic_model_table_version_id_id_uq', ['versionId', 'id'], { unique: true })
export class SemanticModelTableEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'version_id', type: 'bigint' })
  versionId!: string;

  @Column({ name: 'table_code', type: 'varchar', length: 64 })
  tableCode!: string;

  @Column({ name: 'table_name', type: 'varchar', length: 128 })
  tableName!: string;

  @Index()
  @Column({ name: 'source_id', type: 'bigint' })
  sourceId!: string;

  @Column({ name: 'schema_name', type: 'varchar', length: 128, nullable: true })
  schemaName!: string | null;

  @Column({ name: 'physical_table_name', type: 'varchar', length: 128 })
  physicalTableName!: string;

  @Column({ name: 'table_alias', type: 'varchar', length: 64 })
  tableAlias!: string;

  @Column({ type: 'varchar', length: 512, nullable: true })
  description!: string | null;

  @Column({ name: 'sort_no', type: 'int', default: 0 })
  sortNo!: number;
}
