import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('semantic_model_metric')
@Index(['versionId', 'metricCode'], { unique: true })
export class SemanticModelMetricEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'version_id', type: 'bigint' })
  versionId!: string;

  @Column({ name: 'metric_code', type: 'varchar', length: 128 })
  metricCode!: string;

  @Column({ name: 'metric_name', type: 'varchar', length: 128 })
  metricName!: string;

  @Column({ type: 'text' })
  expression!: string;

  @Column({
    name: 'field_dependencies',
    type: 'jsonb',
    default: () => "'[]'::jsonb",
  })
  fieldDependencies!: string[];

  @Column({
    name: 'metric_dependencies',
    type: 'jsonb',
    default: () => "'[]'::jsonb",
  })
  metricDependencies!: string[];

  @Column({
    name: 'display_format',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  displayFormat!: string | null;

  @Column({ type: 'varchar', length: 512, nullable: true })
  description!: string | null;

  @Column({ name: 'is_authoritative', type: 'boolean', default: false })
  isAuthoritative!: boolean;

  @Column({ name: 'sort_no', type: 'int', default: 0 })
  sortNo!: number;
}
