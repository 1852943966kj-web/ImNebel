import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalysisTableEntity, DashboardVersionEntity, DatasetEntity, DatasetFieldEntity } from '../../database';
import { PermissionModule } from '../permission/permission.module';
import { DashboardRevisionModule } from '../dashboard-revision/dashboard-revision.module';
import { AnalysisController } from './analysis.controller';
import { AnalysisService } from './analysis.service';
import { AnalysisCacheMetricsService } from './analysis-cache-metrics.service';
import { AnalysisUpstreamCacheService } from './analysis-upstream-cache.service';

@Module({
  imports: [
    PermissionModule,
    DashboardRevisionModule,
    TypeOrmModule.forFeature([
      AnalysisTableEntity,
      DashboardVersionEntity,
      DatasetEntity,
      DatasetFieldEntity,
    ]),
  ],
  controllers: [AnalysisController],
  providers: [AnalysisService, AnalysisCacheMetricsService, AnalysisUpstreamCacheService],
  exports: [AnalysisService, AnalysisCacheMetricsService, AnalysisUpstreamCacheService],
})
export class AnalysisModule {}
