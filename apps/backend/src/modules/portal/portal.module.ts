import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DashboardAccessRuleEntity,
  CategoryEntity,
  DashboardEntity,
  DashboardFavoriteEntity,
  DashboardPublishBundleEntity,
  DashboardPublishEntity,
  DashboardRecentEntity,
  DashboardScopeRuleEntity,
  DashboardVersionEntity,
  DepartmentEntity,
  RoleEntity,
  UserEntity,
  UserRoleRelEntity,
} from '../../database';
import { DashboardModule } from '../dashboard/dashboard.module';
import { DashboardRevisionModule } from '../dashboard-revision/dashboard-revision.module';
import { PortalController } from './portal.controller';
import { PortalService } from './portal.service';

@Module({
  imports: [
    DashboardModule,
    DashboardRevisionModule,
    TypeOrmModule.forFeature([
      DashboardEntity,
      DashboardPublishBundleEntity,
      DashboardPublishEntity,
      DashboardScopeRuleEntity,
      DashboardAccessRuleEntity,
      CategoryEntity,
      DashboardVersionEntity,
      DashboardFavoriteEntity,
      DashboardRecentEntity,
      UserEntity,
      RoleEntity,
      UserRoleRelEntity,
      DepartmentEntity,
    ]),
  ],
  controllers: [PortalController],
  providers: [PortalService],
  exports: [PortalService],
})
export class PortalModule {}
