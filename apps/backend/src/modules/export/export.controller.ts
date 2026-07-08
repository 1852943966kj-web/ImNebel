import { Controller, Get, Post, Param, Query, Body, UseGuards, Res } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ExportService } from './export.service';

@UseGuards(JwtAuthGuard)
@Controller('api/portal')
export class ExportController {
  constructor(private readonly exportService: ExportService) {}

  @Get('export-records')
  getExportRecords(
    @CurrentUser('userId') userId: string,
    @Query('pageNo') pageNo?: number,
    @Query('pageSize') pageSize?: number,
  ) {
    return this.exportService.getExportRecords(userId, pageNo ?? 1, pageSize ?? 20);
  }

  @Get('export-records/:id')
  getExportRecord(@Param('id') id: string, @CurrentUser('userId') userId: string) {
    return this.exportService.getExportRecord(userId, id);
  }

  @Get('export-records/:id/download')
  async downloadExportRecord(
    @Param('id') id: string,
    @CurrentUser('userId') userId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const file = await this.exportService.buildExportDownload(userId, id);
    response.setHeader('Content-Type', file.contentType);
    response.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    );
    return file.buffer;
  }

  @Post('dashboards/:dashboardId/export')
  createExportTask(
    @Param('dashboardId') dashboardId: string,
    @CurrentUser('userId') userId: string,
    @Body('format') format: string,
    @Body('filters') filters?: Record<string, unknown>,
  ) {
    return this.exportService.createExportTask(userId, dashboardId, format, filters);
  }
}
