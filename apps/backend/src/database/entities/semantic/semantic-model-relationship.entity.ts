import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

export interface PersistedSemanticJoinCondition {
  leftFieldCode: string;
  rightFieldCode: string;
  operator: 'eq';
}

@Entity('semantic_model_relationship')
@Index(['versionId', 'relationshipCode'], { unique: true })
export class SemanticModelRelationshipEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'version_id', type: 'bigint' })
  versionId!: string;

  @Column({ name: 'relationship_code', type: 'varchar', length: 64 })
  relationshipCode!: string;

  @Column({ name: 'relationship_name', type: 'varchar', length: 128 })
  relationshipName!: string;

  @Index()
  @Column({ name: 'left_table_id', type: 'bigint' })
  leftTableId!: string;

  @Index()
  @Column({ name: 'right_table_id', type: 'bigint' })
  rightTableId!: string;

  @Column({ name: 'join_type', type: 'varchar', length: 16 })
  joinType!: 'inner' | 'left' | 'right' | 'full';

  @Column({ type: 'varchar', length: 32 })
  cardinality!: 'one_to_one' | 'one_to_many' | 'many_to_one' | 'many_to_many';

  @Column({
    name: 'join_conditions',
    type: 'jsonb',
    default: () => "'[]'::jsonb",
  })
  joinConditions!: PersistedSemanticJoinCondition[];

  @Column({ type: 'varchar', length: 512, nullable: true })
  description!: string | null;

  @Column({ name: 'sort_no', type: 'int', default: 0 })
  sortNo!: number;
}
