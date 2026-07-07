import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalysisTableEntity, DatasetEntity, DatasetFieldEntity } from '../../database';
import { PermissionModule } from '../permission/permission.module';
import { AnalysisController } from './analysis.controller';
import { AnalysisService } from './analysis.service';

@Module({
  imports: [
    PermissionModule,
    TypeOrmModule.forFeature([
      AnalysisTableEntity,
      DatasetEntity,
      DatasetFieldEntity,
    ]),
  ],
  controllers: [AnalysisController],
  providers: [AnalysisService],
  exports: [AnalysisService],
})
export class AnalysisModule {}
