import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('sys_user')
export class UserEntity extends AppBaseEntity {
  @Index({ unique: true })
  @Column({ name: 'user_code', type: 'varchar', length: 64 })
  userCode!: string;

  @Column({ type: 'varchar', length: 128 })
  username!: string;

  @Column({ type: 'varchar', length: 32, nullable: true })
  mobile!: string | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  email!: string | null;

  @Column({ name: 'password_hash', type: 'varchar', length: 255, nullable: true, select: false })
  passwordHash!: string | null;

  @Column({ name: 'initial_password', type: 'varchar', length: 128, nullable: true })
  initialPassword!: string | null;

  @Column({ name: 'dept_id', type: 'bigint', nullable: true })
  deptId!: string | null;

  @Column({ name: 'admin_level', type: 'varchar', length: 32, default: 'user' })
  adminLevel!: string;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;

  @Column({ name: 'last_login_at', type: 'timestamp', nullable: true })
  lastLoginAt!: Date | null;
}
