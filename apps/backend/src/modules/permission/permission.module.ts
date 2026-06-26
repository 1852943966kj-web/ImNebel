import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DashboardAccessRuleEntity,
  DataRuleEntity,
  FieldRuleEntity,
  PermissionChangeLogEntity,
  PermissionEntity,
  RolePermissionRelEntity,
  UserEntity,
  UserOwnerRelEntity,
  UserRoleRelEntity,
} from '../../database';
import { PermissionController } from './permission.controller';
import { PermissionService } from './permission.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PermissionEntity,
      RolePermissionRelEntity,
      DashboardAccessRuleEntity,
      DataRuleEntity,
      FieldRuleEntity,
      UserEntity,
      UserRoleRelEntity,
      UserOwnerRelEntity,
      PermissionChangeLogEntity,
    ]),
  ],
  controllers: [PermissionController],
  providers: [PermissionService],
  exports: [PermissionService],
})
export class PermissionModule {}