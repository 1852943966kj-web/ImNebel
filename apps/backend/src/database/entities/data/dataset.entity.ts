import { Column, Entity, Index } from "typeorm";
import { AppBaseEntity } from "../base/app-base.entity";
import { DatasetStatus } from "../../enums/common.enums";

@Entity("data_dataset")
export class DatasetEntity extends AppBaseEntity {
  @Index({ unique: true })
  @Column({ name: "dataset_code", type: "varchar", length: 64 })
  datasetCode!: string;

  @Column({ name: "dataset_name", type: "varchar", length: 128 })
  datasetName!: string;

  @Column({ name: "source_id", type: "bigint" })
  sourceId!: string;

  @Column({ type: "varchar", length: 512, nullable: true })
  description!: string | null;

  @Column({
    type: "enum",
    enum: DatasetStatus,
    default: DatasetStatus.DRAFT,
  })
  status!: DatasetStatus;

  @Column({ name: "latest_data_at", type: "timestamp", nullable: true })
  latestDataAt!: Date | null;

  @Column({ name: "storage_mode", type: "varchar", length: 32, default: "ingested" })
  storageMode!: string;
}
