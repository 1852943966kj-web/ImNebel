import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('sys_role')
export class RoleEntity extends AppBaseEntity {
  @Index({ unique: true })
  @Column({ name: 'role_code', type: 'varchar', length: 64 })
  roleCode!: string;

  @Column({ name: 'role_name', type: 'varchar', length: 128 })
  roleName!: string;

  @Column({ name: 'role_type', type: 'varchar', length: 32, nullable: true })
  roleType!: string | null;

  @Column({ type: 'varchar', length: 512, nullable: true })
  description!: string | null;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;
}