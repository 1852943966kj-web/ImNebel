import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  SemanticModelEntity,
  SemanticModelFieldEntity,
  SemanticModelMetricEntity,
  SemanticModelRelationshipEntity,
  SemanticModelTableEntity,
  SemanticModelVersionEntity,
} from '../../database/entities';
import { PublishedSemanticModelReaderService } from './published-semantic-model-reader.service';
import { SemanticModelController } from './semantic-model.controller';
import { SemanticModelService } from './semantic-model.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SemanticModelEntity,
      SemanticModelVersionEntity,
      SemanticModelTableEntity,
      SemanticModelFieldEntity,
      SemanticModelRelationshipEntity,
      SemanticModelMetricEntity,
    ]),
  ],
  controllers: [SemanticModelController],
  providers: [SemanticModelService, PublishedSemanticModelReaderService],
  exports: [PublishedSemanticModelReaderService],
})
export class SemanticModelModule {}
