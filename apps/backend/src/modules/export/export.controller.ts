import { Controller, Get, Post, Param, Query, Body } from '@nestjs/common';
import { ExportService } from './export.service';

@Controller('api/portal')
export class ExportController {
  constructor(private readonly exportService: ExportService) {}

  @Get('export-records')
  getExportRecords(
    @Query('userId') userId: string,
    @Query('pageNo') pageNo?: number,
    @Query('pageSize') pageSize?: number,
  ) {
    return this.exportService.getExportRecords(userId, pageNo ?? 1, pageSize ?? 20);
  }

  @Get('export-records/:id')
  getExportRecord(@Param('id') id: string) {
    return this.exportService.getExportRecord(id);
  }

  @Post('dashboards/:dashboardId/export')
  createExportTask(
    @Param('dashboardId') dashboardId: string,
    @Body('userId') userId: string,
    @Body('format') format: string,
    @Body('filters') filters?: Record<string, unknown>,
  ) {
    return this.exportService.createExportTask(userId, dashboardId, format, filters);
  }
}
