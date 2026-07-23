import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiGenerationTaskEntity } from '../../database/entities';
import { AiContextModule } from '../ai-context/ai-context.module';
import { AiProviderModule } from '../ai-provider/ai-provider.module';
import { AiGenerationController } from './ai-generation.controller';
import { AiGenerationTaskService } from './ai-generation-task.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([AiGenerationTaskEntity]),
    AiContextModule,
    AiProviderModule,
  ],
  controllers: [AiGenerationController],
  providers: [AiGenerationTaskService],
  exports: [AiGenerationTaskService],
})
export class AiGenerationModule {}
