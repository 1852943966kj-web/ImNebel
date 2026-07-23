import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AiGenerationTaskEntity,
  AiHtmlAssetEntity,
  AiHtmlAssetVersionEntity,
  AiHtmlLocalPatchTaskEntity,
} from '../../database/entities';
import { AiContextModule } from '../ai-context/ai-context.module';
import { AiProviderModule } from '../ai-provider/ai-provider.module';
import { AiHtmlAssetController } from './ai-html-asset.controller';
import { AiHtmlAssetService } from './ai-html-asset.service';
import { AiHtmlEditSessionService } from './ai-html-edit-session.service';
import { AiHtmlLocalPatchTaskService } from './ai-html-local-patch-task.service';
import { AiHtmlMockPreviewService } from './ai-html-mock-preview.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AiGenerationTaskEntity,
      AiHtmlAssetEntity,
      AiHtmlAssetVersionEntity,
      AiHtmlLocalPatchTaskEntity,
    ]),
    AiContextModule,
    AiProviderModule,
  ],
  controllers: [AiHtmlAssetController],
  providers: [
    AiHtmlAssetService,
    AiHtmlMockPreviewService,
    AiHtmlEditSessionService,
    AiHtmlLocalPatchTaskService,
  ],
  exports: [AiHtmlAssetService],
})
export class AiHtmlAssetModule {}
