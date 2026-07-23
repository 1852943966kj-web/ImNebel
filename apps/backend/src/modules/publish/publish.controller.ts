import { Body, Controller, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { SavePublishConfigDto } from './dto/save-publish-config.dto';
import { PublishDashboardDto } from './dto/publish-dashboard.dto';
import { PublishService } from './publish.service';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller()
export class PublishController {
  constructor(private readonly publishService: PublishService) {}

  @Get('api/admin/publish/catalogs')
  @RequirePermission('dashboard:view')
  getCatalogs() {
    return this.publishService.getCatalogs();
  }

  @Get('api/admin/publish/categories')
  @RequirePermission('dashboard:view')
  getCategories() {
    return this.publishService.getCategories();
  }

  @Get('api/admin/publish/dashboards')
  @RequirePermission('dashboard:view')
  listDashboardPublishSummaries(@Query() query: Record<string, unknown>) {
    return this.publishService.listDashboardPublishSummaries(query);
  }

  @Get('api/admin/dashboards/:id/publish-config')
  @RequirePermission('dashboard:view')
  getPublishConfig(@Param('id') id: string) {
    return this.publishService.getPublishConfig(id);
  }

  @Put('api/admin/dashboards/:id/publish-config')
  @RequirePermission('dashboard:publish')
  savePublishConfig(
    @Param('id') id: string,
    @Body() payload: SavePublishConfigDto,
    @CurrentUser('userId') operatorUserId: string,
  ) {
    return this.publishService.savePublishConfig(id, payload, operatorUserId);
  }

  @Post('api/admin/dashboards/:id/publish')
  @RequirePermission('dashboard:publish')
  publishDashboard(
    @Param('id') id: string,
    @Body() payload: PublishDashboardDto,
    @CurrentUser('userId') operatorUserId: string,
  ) {
    return this.publishService.publishDashboard(
      id,
      operatorUserId,
      payload.expectedConfigRevision,
    );
  }

  @Post('api/admin/dashboards/:id/offline')
  @RequirePermission('dashboard:publish')
  offlineDashboard(@Param('id') id: string, @CurrentUser('userId') operatorUserId: string) {
    return this.publishService.offlineDashboard(id, operatorUserId);
  }
}
