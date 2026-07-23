import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DashboardChangeJournalEntity,
  DashboardComponentDependencyEntity,
  DashboardComponentRevisionEntity,
  DashboardDefinitionResolutionEntity,
  DashboardPublishBundleEntity,
  DashboardPublishEntity,
  DashboardRevisionStateEntity,
  DatasetRevisionEntity,
  PermissionRevisionEntity,
} from '../../database/entities';
import { DashboardRevisionService } from './dashboard-revision.service';

@Module({
  imports: [TypeOrmModule.forFeature([
    DashboardRevisionStateEntity, DashboardComponentRevisionEntity, DashboardComponentDependencyEntity,
    DashboardChangeJournalEntity, DashboardDefinitionResolutionEntity, DatasetRevisionEntity,
    PermissionRevisionEntity, DashboardPublishEntity, DashboardPublishBundleEntity,
  ])],
  providers: [DashboardRevisionService],
  exports: [DashboardRevisionService],
})
export class DashboardRevisionModule {}
