import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../base/app-base.entity';
import { SemanticModelVersionStatus } from '../../enums/semantic-model.enums';

@Entity('semantic_model_version')
@Index(['modelId', 'versionNo'], { unique: true })
@Index('semantic_model_version_model_id_id_uq', ['modelId', 'id'], { unique: true })
export class SemanticModelVersionEntity extends AppBaseEntity {
  @Index()
  @Column({ name: 'model_id', type: 'bigint' })
  modelId!: string;

  @Column({ name: 'version_no', type: 'int' })
  versionNo!: number;

  @Column({
    type: 'varchar',
    length: 16,
    default: SemanticModelVersionStatus.DRAFT,
  })
  status!: SemanticModelVersionStatus;

  @Column({ name: 'source_version_id', type: 'bigint', nullable: true })
  sourceVersionId!: string | null;

  @Column({ name: 'definition_revision', type: 'bigint', default: '0' })
  definitionRevision!: string;

  @Column({
    name: 'content_fingerprint',
    type: 'varchar',
    length: 80,
    nullable: true,
  })
  contentFingerprint!: string | null;

  @Column({
    name: 'validation_snapshot',
    type: 'jsonb',
    default: () => "'[]'::jsonb",
  })
  validationSnapshot!: unknown[];

  @Column({ name: 'created_by', type: 'bigint' })
  createdBy!: string;

  @Column({ name: 'updated_by', type: 'bigint' })
  updatedBy!: string;

  @Column({ name: 'published_by', type: 'bigint', nullable: true })
  publishedBy!: string | null;

  @Column({ name: 'published_at', type: 'timestamp', nullable: true })
  publishedAt!: Date | null;
}
