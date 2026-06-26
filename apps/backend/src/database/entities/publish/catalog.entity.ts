import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { CommonStatus } from '../../enums/common.enums';

@Entity('pub_catalog')
export class CatalogEntity extends AppBaseEntity {
  @Index({ unique: true })
  @Column({ name: 'catalog_code', type: 'varchar', length: 64 })
  catalogCode!: string;

  @Column({ name: 'catalog_name', type: 'varchar', length: 128 })
  catalogName!: string;

  @Column({ name: 'parent_id', type: 'bigint', nullable: true })
  parentId!: string | null;

  @Column({ name: 'sort_no', type: 'int', default: 0 })
  sortNo!: number;

  @Column({
    type: 'enum',
    enum: CommonStatus,
    default: CommonStatus.ACTIVE,
  })
  status!: CommonStatus;
}