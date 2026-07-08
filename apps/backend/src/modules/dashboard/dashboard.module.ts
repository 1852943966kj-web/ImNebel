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
import { AnalysisModule } from '../analysis/analysis.module';

@Module({
  imports: [
    AnalysisModule,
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
  providers: [DashboardService],
  exports: [DashboardService],
})
export class DashboardModule {}
