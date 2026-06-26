import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DashboardEntity,
  DashboardFavoriteEntity,
  DashboardPublishEntity,
  DashboardRecentEntity,
  DashboardScopeRuleEntity,
  DashboardVersionEntity,
  DepartmentEntity,
  RoleEntity,
  UserEntity,
  UserRoleRelEntity,
} from '../../database';
import { PortalController } from './portal.controller';
import { PortalService } from './portal.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DashboardEntity,
      DashboardPublishEntity,
      DashboardScopeRuleEntity,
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
