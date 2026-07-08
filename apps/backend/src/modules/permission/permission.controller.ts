import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CreateDashboardAccessRuleDto } from './dto/create-dashboard-access-rule.dto';
import { CreateDataRuleDto } from './dto/create-data-rule.dto';
import { CreateFieldRuleDto } from './dto/create-field-rule.dto';
import { QueryPermissionPreviewDto } from './dto/query-permission-preview.dto';
import { SaveRolePermissionsDto } from './dto/save-role-permissions.dto';
import { PermissionService } from './permission.service';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('api/admin')
export class PermissionController {
  constructor(private readonly permissionService: PermissionService) {}

  @Get('permissions/tree')
  @RequirePermission('role:manage')
  getTree() {
    return this.permissionService.getPermissionTree();
  }

  @Get('roles/:roleId/permissions')
  @RequirePermission('role:manage')
  getRolePermissions(@Param('roleId') roleId: string) {
    return this.permissionService.getRolePermissions(roleId);
  }

  @Put('roles/:roleId/permissions')
  @RequirePermission('role:manage')
  saveRolePermissions(
    @Param('roleId') roleId: string,
    @Body() payload: SaveRolePermissionsDto,
    @CurrentUser('userId') operatorUserId: string,
  ) {
    return this.permissionService.saveRolePermissions(roleId, payload, operatorUserId);
  }

  @Get('dashboard-access-rules')
  @RequirePermission('role:manage')
  getDashboardAccessRules(@Query('dashboardId') dashboardId?: string) {
    return this.permissionService.getDashboardAccessRules(dashboardId);
  }

  @Get('dashboards/:dashboardId/access-rules')
  @RequirePermission('role:manage')
  getRulesByDashboard(@Param('dashboardId') dashboardId: string) {
    return this.permissionService.getDashboardAccessRules(dashboardId);
  }

  @Post('dashboards/:dashboardId/access-rules')
  @RequirePermission('role:manage')
  createDashboardAccessRule(
    @Param('dashboardId') dashboardId: string,
    @Body() payload: CreateDashboardAccessRuleDto,
    @CurrentUser('userId') operatorUserId: string,
  ) {
    return this.permissionService.createDashboardAccessRule(dashboardId, payload, operatorUserId);
  }

  @Delete('dashboard-access-rules/:id')
  @RequirePermission('role:manage')
  deleteDashboardAccessRule(@Param('id') id: string, @CurrentUser('userId') operatorUserId: string) {
    return this.permissionService.deleteDashboardAccessRule(id, operatorUserId);
  }

  @Get('data-rules')
  @RequirePermission('role:manage')
  getDataRules(@Query('datasetId') datasetId?: string) {
    return this.permissionService.getDataRules(datasetId);
  }

  @Get('row-permission-rules')
  @RequirePermission('role:manage')
  getRowPermissionRules(
    @Query('datasetId') datasetId?: string,
    @Query('analysisTableId') analysisTableId?: string,
    @Query('dashboardId') dashboardId?: string,
    @Query('chartId') chartId?: string,
  ) {
    return this.permissionService.getRowPermissionRules({
      datasetId,
      analysisTableId,
      dashboardId,
      chartId,
    });
  }

  @Post('row-permission-rules')
  @RequirePermission('role:manage')
  createRowPermissionRule(@Body() payload: any, @CurrentUser('userId') operatorUserId: string) {
    return this.permissionService.createRowPermissionRule(payload, operatorUserId);
  }

  @Put('row-permission-rules/:id')
  @RequirePermission('role:manage')
  updateRowPermissionRule(
    @Param('id') id: string,
    @Body() payload: any,
    @CurrentUser('userId') operatorUserId: string,
  ) {
    return this.permissionService.updateRowPermissionRule(id, payload, operatorUserId);
  }

  @Delete('row-permission-rules/:id')
  @RequirePermission('role:manage')
  deleteRowPermissionRule(@Param('id') id: string, @CurrentUser('userId') operatorUserId: string) {
    return this.permissionService.deleteRowPermissionRule(id, operatorUserId);
  }

  @Post('row-permission-rules/preview')
  @RequirePermission('role:manage')
  previewRowPermission(@Body() payload: any) {
    return this.permissionService.previewRowPermission(payload);
  }

  @Get('datasets/:datasetId/data-rules')
  @RequirePermission('role:manage')
  getDatasetDataRules(@Param('datasetId') datasetId: string) {
    return this.permissionService.getDataRules(datasetId);
  }

  @Post('datasets/:datasetId/data-rules')
  @RequirePermission('role:manage')
  createDataRule(
    @Param('datasetId') datasetId: string,
    @Body() payload: CreateDataRuleDto,
    @CurrentUser('userId') operatorUserId: string,
  ) {
    return this.permissionService.createDataRule(datasetId, payload, operatorUserId);
  }

  @Get('field-rules')
  @RequirePermission('role:manage')
  getFieldRules(@Query('datasetId') datasetId?: string) {
    return this.permissionService.getFieldRules(datasetId);
  }

  @Post('datasets/:datasetId/field-rules')
  @RequirePermission('role:manage')
  createFieldRule(
    @Param('datasetId') datasetId: string,
    @Body() payload: CreateFieldRuleDto,
    @CurrentUser('userId') operatorUserId: string,
  ) {
    return this.permissionService.createFieldRule(datasetId, payload, operatorUserId);
  }

  @Delete('field-rules/:id')
  @RequirePermission('role:manage')
  deleteFieldRule(@Param('id') id: string, @CurrentUser('userId') operatorUserId: string) {
    return this.permissionService.deleteFieldRule(id, operatorUserId);
  }

  @Get('permission-preview')
  @RequirePermission('role:manage')
  previewPermissions(@Query() query: QueryPermissionPreviewDto) {
    return this.permissionService.previewPermissions(query);
  }
}
