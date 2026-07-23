import { Column, Entity, Index } from 'typeorm';
import { AiHtmlAssetStatus } from '../../enums/ai-html-asset.enums';
import { AppBaseEntity } from '../base/app-base.entity';

@Entity('ai_html_asset')
@Index('ai_html_asset_semantic_created_idx', [
  'semanticModelVersionId',
  'createdAt',
])
export class AiHtmlAssetEntity extends AppBaseEntity {
  @Column({ name: 'asset_name', type: 'varchar', length: 128 })
  assetName!: string;

  @Column({ name: 'semantic_model_id', type: 'bigint' })
  semanticModelId!: string;

  @Column({ name: 'semantic_model_version_id', type: 'bigint' })
  semanticModelVersionId!: string;

  @Column({ type: 'varchar', length: 16 })
  status!: AiHtmlAssetStatus;

  @Column({ name: 'current_version_id', type: 'bigint', nullable: true })
  currentVersionId!: string | null;

  @Column({ name: 'created_by', type: 'bigint' })
  createdBy!: string;

  @Column({ name: 'updated_by', type: 'bigint' })
  updatedBy!: string;
}
