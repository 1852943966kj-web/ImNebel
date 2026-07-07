import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CreateDashboardDto } from './dto/create-dashboard.dto';
import { PreviewDashboardDto } from './dto/preview-dashboard.dto';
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
  getDashboards(@Query() query: QueryDashboardsDto) {
    return this.dashboardService.getDashboards(query);
  }

  @Get(':id')
  getDashboard(@Param('id') id: string) {
    return this.dashboardService.getDashboard(id);
  }

  @Post()
  createDashboard(@Body() payload: CreateDashboardDto) {
    return this.dashboardService.createDashboard(payload);
  }

  @Put(':id')
  updateDashboard(@Param('id') id: string, @Body() payload: UpdateDashboardDto) {
    return this.dashboardService.updateDashboard(id, payload);
  }

  @Get(':id/config')
  getDashboardConfig(@Param('id') id: string) {
    return this.dashboardService.getDashboardConfig(id);
  }

  @Put(':id/config')
  saveDashboardConfig(@Param('id') id: string, @Body() payload: SaveDashboardConfigDto) {
    return this.dashboardService.saveDashboardConfig(id, payload);
  }

  @Post(':id/preview')
  previewDashboard(
    @Param('id') id: string,
    @Body() payload: PreviewDashboardDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.dashboardService.previewDashboard(id, { ...(payload || {}), userId, accessContext: 'adminDesign' } as any);
  }

  @Post(':id/filter-options/:filterId')
  getDashboardFilterOptions(
    @Param('id') id: string,
    @Param('filterId') filterId: string,
    @Body() payload: PreviewDashboardDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.dashboardService.getDashboardFilterOptions(id, filterId, {
      ...(payload || {}),
      userId,
      accessContext: 'adminDesign',
    } as any);
  }

  @Get(':id/versions')
  getDashboardVersions(@Param('id') id: string) {
    return this.dashboardService.getDashboardVersions(id);
  }

  @Delete(':id')
  deleteDashboard(@Param('id') id: string) {
    return this.dashboardService.deleteDashboard(id);
  }

  @Post(':id/versions')
  saveDashboardVersion(@Param('id') id: string, @Body() payload: SaveDashboardVersionDto) {
    return this.dashboardService.saveDashboardVersion(id, payload);
  }
}
