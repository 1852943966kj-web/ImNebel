import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('dashboard_component_dependency')
@Index(['dashboardId', 'componentId', 'analysisTableId', 'inputNodeId', 'datasetId'], { unique: true })
export class DashboardComponentDependencyEntity extends AppBaseEntity {
  @Column({ name: 'dashboard_id', type: 'bigint' }) dashboardId!: string;
  @Column({ name: 'component_id', type: 'varchar', length: 128 }) componentId!: string;
  @Column({ name: 'analysis_table_id', type: 'bigint', nullable: true }) analysisTableId!: string | null;
  @Column({ name: 'input_node_id', type: 'varchar', length: 128, nullable: true }) inputNodeId!: string | null;
  @Column({ name: 'dataset_id', type: 'bigint', nullable: true }) datasetId!: string | null;
  @Column({ name: 'upstream_node_ids', type: 'jsonb', default: [] }) upstreamNodeIds!: string[];
  @Column({ name: 'upstream_fingerprints', type: 'jsonb', default: {} }) upstreamFingerprints!: Record<string, string>;
}
