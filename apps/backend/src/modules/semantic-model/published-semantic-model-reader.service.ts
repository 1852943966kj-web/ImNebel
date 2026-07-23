import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  SemanticModelEntity,
  SemanticModelVersionEntity,
} from '../../database/entities';
import { SemanticModelVersionStatus } from './semantic-model.types';
import { loadSemanticModelSnapshot } from './semantic-model-snapshot.loader';

@Injectable()
export class PublishedSemanticModelReaderService {
  constructor(private readonly dataSource: DataSource) {}

  async getPublishedVersion(versionId: string) {
    const version = await this.dataSource.manager
      .getRepository(SemanticModelVersionEntity)
      .findOne({
        where: { id: versionId, status: SemanticModelVersionStatus.PUBLISHED },
      });
    if (!version)
      throw new NotFoundException('PUBLISHED_SEMANTIC_MODEL_VERSION_NOT_FOUND');
    const snapshot = await loadSemanticModelSnapshot(
      this.dataSource.manager,
      version.id,
    );
    if (
      !snapshot ||
      snapshot.version.status !== SemanticModelVersionStatus.PUBLISHED
    ) {
      throw new NotFoundException('PUBLISHED_SEMANTIC_MODEL_VERSION_NOT_FOUND');
    }
    return snapshot;
  }

  async getCurrentPublishedVersion(modelId: string) {
    const model = await this.dataSource.manager
      .getRepository(SemanticModelEntity)
      .findOne({
        where: { id: modelId },
      });
    if (!model?.currentPublishedVersionId) {
      throw new NotFoundException('PUBLISHED_SEMANTIC_MODEL_VERSION_NOT_FOUND');
    }
    return this.getPublishedVersion(model.currentPublishedVersionId);
  }
}
