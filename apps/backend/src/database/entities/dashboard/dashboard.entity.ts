import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { DashboardStatus } from '../../enums/common.enums';

@Entity('bi_dashboard')
export class DashboardEntity extends AppBaseEntity {
  @Index({ unique: true })
  @Column({ name: 'dashboard_code', type: 'varchar', length: 64 })
  dashboardCode!: string;

  @Column({ name: 'dashboard_name', type: 'varchar', length: 128 })
  dashboardName!: string;

  @Column({ type: 'varchar', length: 512, nullable: true })
  description!: string | null;

  @Column({ name: 'cover_image_url', type: 'varchar', length: 512, nullable: true })
  coverImageUrl!: string | null;

  @Column({ name: 'dataset_id', type: 'bigint', nullable: true })
  datasetId!: string | null;

  @Column({
    type: 'enum',
    enum: DashboardStatus,
    default: DashboardStatus.DRAFT,
  })
  status!: DashboardStatus;

  @Column({ name: 'current_version_no', type: 'int', default: 1 })
  currentVersionNo!: number;

  @Column({ name: 'allow_export', type: 'boolean', default: false })
  allowExport!: boolean;

  @Column({ name: 'allow_detail_view', type: 'boolean', default: false })
  allowDetailView!: boolean;
}
