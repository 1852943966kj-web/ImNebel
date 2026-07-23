import { Module } from '@nestjs/common';
import { SemanticModelModule } from '../semantic-model/semantic-model.module';
import { AiContextCompilerService } from './ai-context-compiler.service';

@Module({
  imports: [SemanticModelModule],
  providers: [AiContextCompilerService],
  exports: [AiContextCompilerService],
})
export class AiContextModule {}
