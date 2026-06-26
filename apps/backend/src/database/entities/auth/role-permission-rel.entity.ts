import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('auth_role_permission_rel')
@Index(['roleId', 'permissionId'], { unique: true })
export class RolePermissionRelEntity extends AppBaseEntity {
  @Column({ name: 'role_id', type: 'bigint' })
  roleId!: string;

  @Column({ name: 'permission_id', type: 'bigint' })
  permissionId!: string;
}