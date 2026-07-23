import { Body, Controller, Get, Headers, Param, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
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

  @Get('dashboards/:id/revisions')
  async getPortalDashboardRevisions(
    @Param('id') id: string,
    @CurrentUser('userId') userId: string,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.portalService.getPortalDashboardRevisions(id, userId, ifNoneMatch);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('ETag', result.etag);
    if (result.status === 304) {
      response.status(304);
      return;
    }
    return result.data;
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
    @Body() payload?: Record<string, unknown>,
  ) {
    return this.portalService.getPortalDashboardFilterOptions(id, filterId, userId, payload ?? {});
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
