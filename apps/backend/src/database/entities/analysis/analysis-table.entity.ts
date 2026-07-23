import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('bi_analysis_table')
export class AnalysisTableEntity extends AppBaseEntity {
  @Index({ unique: true })
  @Column({ name: 'table_code', type: 'varchar', length: 64 })
  tableCode!: string;

  @Column({ name: 'table_name', type: 'varchar', length: 128 })
  tableName!: string;

  @Column({ name: 'dataset_id', type: 'bigint' })
  datasetId!: string;

  @Column({ type: 'varchar', length: 512, nullable: true })
  description!: string | null;

  // 处理链路配置: [{stepId, stepType, config}]
  @Column({ name: 'flow_config', type: 'jsonb', default: [] })
  flowConfig!: Array<Record<string, unknown>> | Record<string, unknown>;

  // 图表定义: [{chartCode, chartType, title, xField, yFields, legendField, displayFormat}]
  @Column({ name: 'chart_defs', type: 'jsonb', default: [] })
  chartDefs!: Array<Record<string, unknown>>;

  // 表关联配置: [{relationId, leftTableName, rightTableName, joinType, cardinality, conditions}]
  @Column({ name: 'table_relations', type: 'jsonb', default: [] })
  tableRelations!: Array<Record<string, unknown>>;

  // 当前选中的数据表名
  @Column({ name: 'selected_table', type: 'varchar', length: 128, nullable: true })
  selectedTable!: string | null;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;
}
