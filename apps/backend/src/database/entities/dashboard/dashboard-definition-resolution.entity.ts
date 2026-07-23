import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('dashboard_definition_resolution')
@Index(['dashboardId', 'componentId'], { unique: true })
export class DashboardDefinitionResolutionEntity extends AppBaseEntity {
  @Column({ name: 'dashboard_id', type: 'bigint' }) dashboardId!: string;
  @Column({ name: 'component_id', type: 'varchar', length: 128 }) componentId!: string;
  @Column({ name: 'resolved_definition', type: 'jsonb', nullable: true }) resolvedDefinition!: Record<string, unknown> | null;
  @Column({ name: 'last_good_definition', type: 'jsonb', nullable: true }) lastGoodDefinition!: Record<string, unknown> | null;
  @Column({ name: 'source_revision', type: 'bigint', default: '0' }) sourceRevision!: string;
  @Column({ name: 'source_fingerprint', type: 'varchar', length: 128, default: '' }) sourceFingerprint!: string;
  @Column({ type: 'varchar', length: 32, default: 'unresolved' }) status!: string;
  @Column({ type: 'jsonb', default: [] }) issues!: unknown[];
  @Column({ name: 'available_filter_fields', type: 'jsonb', default: [] }) availableFilterFields!: string[];
  @Column({ name: 'last_success_at', type: 'timestamp', nullable: true }) lastSuccessAt!: Date | null;
}
