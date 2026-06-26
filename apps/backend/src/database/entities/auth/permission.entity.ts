import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('auth_permission')
export class PermissionEntity extends AppBaseEntity {
  @Index({ unique: true })
  @Column({ name: 'permission_code', type: 'varchar', length: 128 })
  permissionCode!: string;

  @Column({ name: 'permission_name', type: 'varchar', length: 128 })
  permissionName!: string;

  @Column({ name: 'module_code', type: 'varchar', length: 64 })
  moduleCode!: string;

  @Column({ name: 'permission_type', type: 'varchar', length: 32 })
  permissionType!: string;

  @Column({ name: 'parent_id', type: 'bigint', nullable: true })
  parentId!: string | null;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;
}