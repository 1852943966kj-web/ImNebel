import { Body, Controller, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { SavePublishConfigDto } from './dto/save-publish-config.dto';
import { PublishService } from './publish.service';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller()
export class PublishController {
  constructor(private readonly publishService: PublishService) {}

  @Get('api/admin/publish/catalogs')
  getCatalogs() {
    return this.publishService.getCatalogs();
  }

  @Get('api/admin/publish/categories')
  getCategories() {
    return this.publishService.getCategories();
  }

  @Get('api/admin/dashboards/:id/publish-config')
  getPublishConfig(@Param('id') id: string) {
    return this.publishService.getPublishConfig(id);
  }

  @Put('api/admin/dashboards/:id/publish-config')
  savePublishConfig(@Param('id') id: string, @Body() payload: SavePublishConfigDto) {
    return this.publishService.savePublishConfig(id, payload);
  }

  @Post('api/admin/dashboards/:id/publish')
  publishDashboard(@Param('id') id: string) {
    return this.publishService.publishDashboard(id);
  }

  @Post('api/admin/dashboards/:id/offline')
  offlineDashboard(@Param('id') id: string) {
    return this.publishService.offlineDashboard(id);
  }
}
