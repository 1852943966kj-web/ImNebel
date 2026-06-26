import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('pub_category')
export class CategoryEntity extends AppBaseEntity {
  @Index({ unique: true })
  @Column({ name: 'category_code', type: 'varchar', length: 64 })
  categoryCode!: string;

  @Column({ name: 'category_name', type: 'varchar', length: 128 })
  categoryName!: string;

  @Column({ name: 'sort_no', type: 'int', default: 0 })
  sortNo!: number;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;
}