import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('sys_department')
export class DepartmentEntity extends AppBaseEntity {
  @Index({ unique: true })
  @Column({ name: 'dept_code', type: 'varchar', length: 64 })
  deptCode!: string;

  @Column({ name: 'dept_name', type: 'varchar', length: 128 })
  deptName!: string;

  @Column({ name: 'parent_id', type: 'bigint', nullable: true })
  parentId!: string | null;

  @Column({ name: 'dept_path', type: 'varchar', length: 512, nullable: true })
  deptPath!: string | null;

  @Column({ name: 'leader_user_id', type: 'bigint', nullable: true })
  leaderUserId!: string | null;

  @Column({ name: 'sort_no', type: 'int', default: 0 })
  sortNo!: number;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;
}