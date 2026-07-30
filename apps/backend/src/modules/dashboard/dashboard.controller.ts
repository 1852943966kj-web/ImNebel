import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { CreateDashboardDto } from './dto/create-dashboard.dto';
import { DraftDashboardFilterOptionsDto } from './dto/dashboard-filter-options.dto';
import { PreviewDashboardDto } from './dto/preview-dashboard.dto';
import { QueryDashboardRevisionsDto } from './dto/query-dashboard-revisions.dto';
import { QueryDashboardsDto } from './dto/query-dashboards.dto';
import { SaveDashboardConfigDto } from './dto/save-dashboard-config.dto';
import { SaveDashboardVersionDto } from './dto/save-dashboard-version.dto';
import { UpdateDashboardDto } from './dto/update-dashboard.dto';
import { DashboardService } from './dashboard.service';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('api/admin/dashboards')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get()
  @RequirePermission('dashboard:view')
  getDashboards(@Query() query: QueryDashboardsDto) {
    return this.dashboardService.getDashboards(query);
  }

  @Get(':id')
  @RequirePermission('dashboard:view')
  getDashboard(@Param('id') id: string) {
    return this.dashboardService.getDashboard(id);
  }

  @Post()
  @RequirePermission('dashboard:create')
  createDashboard(@Body() payload: CreateDashboardDto) {
    return this.dashboardService.createDashboard(payload);
  }

  @Put(':id')
  @RequirePermission('dashboard:edit')
  updateDashboard(@Param('id') id: string, @Body() payload: UpdateDashboardDto) {
    return this.dashboardService.updateDashboard(id, payload);
  }

  @Get(':id/config')
  @RequirePermission('dashboard:view')
  getDashboardConfig(@Param('id') id: string) {
    return this.dashboardService.getDashboardConfig(id);
  }

  @Get(':id/revisions')
  @RequirePermission('dashboard:view')
  async getDashboardRevisions(
    @Param('id') id: string,
    @Query() query: QueryDashboardRevisionsDto,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.dashboardService.getDashboardRevisions(id, query, ifNoneMatch);
    response.setHeader('Cache-Control', 'no-store');
    if (result.etag) response.setHeader('ETag', result.etag);
    if (result.status === 304) {
      response.status(304);
      return;
    }
    return result.data;
  }

  @Get(':id/components')
  @RequirePermission('dashboard:view')
  getDashboardComponentDefinitions(@Param('id') id: string, @Query('ids') ids: string) {
    return this.dashboardService.getDashboardComponentDefinitions(id, ids);
  }

  @Put(':id/config')
  @RequirePermission('dashboard:edit')
  saveDashboardConfig(
    @Param('id') id: string,
    @Body() payload: SaveDashboardConfigDto,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.dashboardService.saveDashboardConfig(id, payload, ifMatch);
  }

  @Post(':id/preview')
  @RequirePermission('dashboard:view')
  previewDashboard(
    @Param('id') id: string,
    @Body() payload: PreviewDashboardDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.dashboardService.previewDashboard(id, { ...(payload || {}), userId, accessContext: 'adminDesign' } as any);
  }

  @Post(':id/filter-options/:filterId')
  @RequirePermission('dashboard:view')
  getDashboardFilterOptions(
    @Param('id') id: string,
    @Param('filterId') filterId: string,
    @Req() request: Request,
    @CurrentUser('userId') userId: string,
  ) {
    const payload = request.body && typeof request.body === 'object'
      ? request.body as Record<string, unknown>
      : {};
    if (Object.keys(payload || {}).length > 0) {
      throw new BadRequestException('已保存筛选器选项接口不接受草稿配置');
    }
    return this.dashboardService.getDashboardFilterOptions(id, filterId, {
      ...(payload || {}),
      userId,
      accessContext: 'adminDesign',
    } as any);
  }

  @Post(':id/filter-options/:filterId/draft')
  @RequirePermission('dashboard:edit', 'dataset:view')
  getDashboardDraftFilterOptions(
    @Param('id') id: string,
    @Param('filterId') filterId: string,
    @Body() payload: DraftDashboardFilterOptionsDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.dashboardService.getDashboardDraftFilterOptions(id, filterId, {
      ...payload,
      userId,
      accessContext: 'adminDesign',
    });
  }

  @Get(':id/versions')
  @RequirePermission('dashboard:view')
  getDashboardVersions(@Param('id') id: string) {
    return this.dashboardService.getDashboardVersions(id);
  }

  @Delete(':id')
  @RequirePermission('dashboard:delete')
  deleteDashboard(@Param('id') id: string, @CurrentUser('userId') userId: string) {
    return this.dashboardService.deleteDashboard(id, userId);
  }

  @Post(':id/versions')
  @RequirePermission('dashboard:edit')
  saveDashboardVersion(@Param('id') id: string, @Body() payload: SaveDashboardVersionDto) {
    return this.dashboardService.saveDashboardVersion(id, payload);
  }
}
