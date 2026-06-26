import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('sys_user_owner_rel')
export class UserOwnerRelEntity extends AppBaseEntity {
  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Index()
  @Column({ name: 'owner_type', type: 'varchar', length: 64 })
  ownerType!: string;

  @Index()
  @Column({ name: 'owner_object_code', type: 'varchar', length: 128 })
  ownerObjectCode!: string;

  @Column({ name: 'owner_object_name', type: 'varchar', length: 256 })
  ownerObjectName!: string;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;

  @Column({ name: 'effective_from', type: 'timestamp', nullable: true })
  effectiveFrom!: Date | null;

  @Column({ name: 'effective_to', type: 'timestamp', nullable: true })
  effectiveTo!: Date | null;
}