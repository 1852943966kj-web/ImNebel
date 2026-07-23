import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('dashboard_component_revision')
@Index(['dashboardId', 'componentId'], { unique: true })
export class DashboardComponentRevisionEntity extends AppBaseEntity {
  @Column({ name: 'dashboard_id', type: 'bigint' }) dashboardId!: string;
  @Column({ name: 'component_id', type: 'varchar', length: 128 }) componentId!: string;
  @Column({ name: 'definition_revision', type: 'bigint', default: '0' }) definitionRevision!: string;
  @Column({ name: 'data_dependency_revision', type: 'bigint', default: '0' }) dataDependencyRevision!: string;
  @Column({ name: 'definition_fingerprint', type: 'varchar', length: 128, default: '' }) definitionFingerprint!: string;
}
