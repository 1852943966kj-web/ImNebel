import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DashboardEntity,
  DashboardTagRelEntity,
  DashboardVersionEntity,
  DatasetEntity,
  DashboardAccessRuleEntity,
  DashboardPublishEntity,
  DashboardScopeRuleEntity,
  DashboardFavoriteEntity,
  DashboardRecentEntity,
  DashboardExportRecordEntity,
  DashboardPublishLogEntity,
  DataSourceEntity,
  DatasetFieldEntity,
  FieldMappingEntity,
  ComputedFieldEntity,
  OperationLogEntity,
} from '../../database';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { DashboardPreviewCacheService } from './dashboard-preview-cache.service';
import { AnalysisModule } from '../analysis/analysis.module';
import { DataModule } from '../data/data.module';
import { DashboardRevisionModule } from '../dashboard-revision/dashboard-revision.module';
import { DashboardResolutionModule } from '../dashboard-resolution/dashboard-resolution.module';

@Module({
  imports: [
    AnalysisModule,
    DataModule,
    DashboardRevisionModule,
    DashboardResolutionModule,
    TypeOrmModule.forFeature([
      DashboardEntity,
      DashboardVersionEntity,
      DashboardTagRelEntity,
      DataSourceEntity,
      DatasetEntity,
      DashboardAccessRuleEntity,
      DashboardPublishEntity,
      DashboardScopeRuleEntity,
      DashboardFavoriteEntity,
      DashboardRecentEntity,
      DashboardExportRecordEntity,
      DashboardPublishLogEntity,
      DatasetFieldEntity,
      FieldMappingEntity,
      ComputedFieldEntity,
      OperationLogEntity,
    ]),
  ],
  controllers: [DashboardController],
  providers: [DashboardService, DashboardPreviewCacheService],
  exports: [DashboardService, DashboardPreviewCacheService],
})
export class DashboardModule {}
