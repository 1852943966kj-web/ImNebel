import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PortalService } from './portal.service';

@Controller('api/portal')
@UseGuards(JwtAuthGuard)
export class PortalController {
  constructor(private readonly portalService: PortalService) {}

  @Get('dashboards')
  getPortalDashboards(@CurrentUser('userId') userId: string) {
    return this.portalService.getPortalDashboards(userId);
  }

  @Get('dashboards/:id')
  getPortalDashboardDetail(@Param('id') id: string, @CurrentUser('userId') userId: string) {
    return this.portalService.getPortalDashboardDetail(id, userId);
  }

  @Post('dashboards/:id/data')
  getPortalDashboardData(
    @Param('id') id: string,
    @CurrentUser('userId') userId: string,
    @Body() payload?: Record<string, unknown>,
  ) {
    return this.portalService.getPortalDashboardData(id, userId, payload ?? {});
  }

  @Post('dashboards/:id/filter-options/:filterId')
  getPortalDashboardFilterOptions(
    @Param('id') id: string,
    @Param('filterId') filterId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.portalService.getPortalDashboardFilterOptions(id, filterId, userId);
  }

  @Post('dashboards/:id/favorite')
  toggleFavorite(@Param('id') id: string, @CurrentUser('userId') userId: string) {
    return this.portalService.toggleFavorite(id, userId);
  }

  @Get('favorites')
  getFavorites(@CurrentUser('userId') userId: string) {
    return this.portalService.getFavorites(userId);
  }

  @Post('dashboards/:id/recent-view')
  saveRecentView(
    @Param('id') id: string,
    @CurrentUser('userId') userId: string,
    @Body() payload?: Record<string, unknown>,
  ) {
    return this.portalService.saveRecentView(id, userId, payload ?? {});
  }

  @Get('recent-dashboards')
  getRecentDashboards(@CurrentUser('userId') userId: string) {
    return this.portalService.getRecentDashboards(userId);
  }
}
