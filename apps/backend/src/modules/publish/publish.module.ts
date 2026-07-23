import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  CatalogEntity,
  CategoryEntity,
  DashboardAccessRuleEntity,
  DashboardDefinitionResolutionEntity,
  DashboardEntity,
  DashboardPublishBundleEntity,
  DashboardPublishEntity,
  DashboardPublishLogEntity,
  DashboardScopeRuleEntity,
  DashboardVersionEntity,
} from '../../database';
import { PublishController } from './publish.controller';
import { PublishService } from './publish.service';
import { DashboardPublishBundleService } from './dashboard-publish-bundle.service';
import { DashboardRevisionModule } from '../dashboard-revision/dashboard-revision.module';
import { DashboardResolutionModule } from '../dashboard-resolution/dashboard-resolution.module';
import { AuditModule } from '../audit/audit.module';

@Module({
  imports: [
    AuditModule,
    DashboardRevisionModule,
    DashboardResolutionModule,
    TypeOrmModule.forFeature([
      CatalogEntity,
      CategoryEntity,
      DashboardAccessRuleEntity,
      DashboardDefinitionResolutionEntity,
      DashboardEntity,
      DashboardPublishBundleEntity,
      DashboardPublishEntity,
      DashboardScopeRuleEntity,
      DashboardPublishLogEntity,
      DashboardVersionEntity,
    ]),
  ],
  controllers: [PublishController],
  providers: [PublishService, DashboardPublishBundleService],
  exports: [PublishService],
})
export class PublishModule {}
