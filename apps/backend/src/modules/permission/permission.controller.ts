import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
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
  getTree() {
    return this.permissionService.getPermissionTree();
  }

  @Get('roles/:roleId/permissions')
  getRolePermissions(@Param('roleId') roleId: string) {
    return this.permissionService.getRolePermissions(roleId);
  }

  @Put('roles/:roleId/permissions')
  saveRolePermissions(
    @Param('roleId') roleId: string,
    @Body() payload: SaveRolePermissionsDto,
  ) {
    return this.permissionService.saveRolePermissions(roleId, payload);
  }

  @Get('dashboard-access-rules')
  getDashboardAccessRules(@Query('dashboardId') dashboardId?: string) {
    return this.permissionService.getDashboardAccessRules(dashboardId);
  }

  @Get('dashboards/:dashboardId/access-rules')
  getRulesByDashboard(@Param('dashboardId') dashboardId: string) {
    return this.permissionService.getDashboardAccessRules(dashboardId);
  }

  @Post('dashboards/:dashboardId/access-rules')
  createDashboardAccessRule(
    @Param('dashboardId') dashboardId: string,
    @Body() payload: CreateDashboardAccessRuleDto,
  ) {
    return this.permissionService.createDashboardAccessRule(dashboardId, payload);
  }

  @Delete('dashboard-access-rules/:id')
  deleteDashboardAccessRule(@Param('id') id: string) {
    return this.permissionService.deleteDashboardAccessRule(id);
  }

  @Get('data-rules')
  getDataRules(@Query('datasetId') datasetId?: string) {
    return this.permissionService.getDataRules(datasetId);
  }

  @Get('row-permission-rules')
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
  createRowPermissionRule(@Body() payload: any) {
    return this.permissionService.createRowPermissionRule(payload);
  }

  @Put('row-permission-rules/:id')
  updateRowPermissionRule(@Param('id') id: string, @Body() payload: any) {
    return this.permissionService.updateRowPermissionRule(id, payload);
  }

  @Delete('row-permission-rules/:id')
  deleteRowPermissionRule(@Param('id') id: string) {
    return this.permissionService.deleteRowPermissionRule(id);
  }

  @Post('row-permission-rules/preview')
  previewRowPermission(@Body() payload: any) {
    return this.permissionService.previewRowPermission(payload);
  }

  @Get('datasets/:datasetId/data-rules')
  getDatasetDataRules(@Param('datasetId') datasetId: string) {
    return this.permissionService.getDataRules(datasetId);
  }

  @Post('datasets/:datasetId/data-rules')
  createDataRule(
    @Param('datasetId') datasetId: string,
    @Body() payload: CreateDataRuleDto,
  ) {
    return this.permissionService.createDataRule(datasetId, payload);
  }

  @Get('field-rules')
  getFieldRules(@Query('datasetId') datasetId?: string) {
    return this.permissionService.getFieldRules(datasetId);
  }

  @Post('datasets/:datasetId/field-rules')
  createFieldRule(
    @Param('datasetId') datasetId: string,
    @Body() payload: CreateFieldRuleDto,
  ) {
    return this.permissionService.createFieldRule(datasetId, payload);
  }

  @Delete('field-rules/:id')
  deleteFieldRule(@Param('id') id: string) {
    return this.permissionService.deleteFieldRule(id);
  }

  @Get('permission-preview')
  previewPermissions(@Query() query: QueryPermissionPreviewDto) {
    return this.permissionService.previewPermissions(query);
  }
}
