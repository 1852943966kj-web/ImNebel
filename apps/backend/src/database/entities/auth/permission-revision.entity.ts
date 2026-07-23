import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('permission_revision')
@Index(['scopeKey'], { unique: true })
export class PermissionRevisionEntity extends AppBaseEntity {
  @Column({ name: 'scope_key', type: 'varchar', length: 128, default: 'global' }) scopeKey!: string;
  @Column({ name: 'permission_revision', type: 'bigint', default: '0' }) permissionRevision!: string;
}
