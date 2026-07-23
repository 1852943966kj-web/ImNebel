import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('dashboard_publish_bundle')
@Index(['dashboardId', 'publishRevision'], { unique: true })
export class DashboardPublishBundleEntity extends AppBaseEntity {
  @Column({ name: 'dashboard_id', type: 'bigint' }) dashboardId!: string;
  @Column({ name: 'publish_revision', type: 'bigint' }) publishRevision!: string;
  @Column({ name: 'bundle_json', type: 'jsonb' }) bundleJson!: Record<string, unknown>;
  @Column({ name: 'theme_fingerprint', type: 'varchar', length: 128 }) themeFingerprint!: string;
}
