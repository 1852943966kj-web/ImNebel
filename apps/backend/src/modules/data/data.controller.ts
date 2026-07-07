import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { CreateComputedFieldDto } from './dto/create-computed-field.dto';
import { CreateDatasetDto } from './dto/create-dataset.dto';
import { CreateDataSourceDto } from './dto/create-data-source.dto';
import { QueryDatasetsDto } from './dto/query-datasets.dto';
import { QueryDataSourcesDto } from './dto/query-data-sources.dto';
import { UpdateComputedFieldDto } from './dto/update-computed-field.dto';
import { UpdateDatasetFieldsDto } from './dto/update-dataset-fields.dto';
import { UpdateDatasetDto } from './dto/update-dataset.dto';
import { UpdateDataSourceDto } from './dto/update-data-source.dto';
import { UpdateFieldMappingsDto } from './dto/update-field-mappings.dto';
import { ValidateComputedFieldDto } from './dto/validate-computed-field.dto';
import { DataService } from './data.service';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('api/admin')
export class DataController {
  constructor(private readonly dataService: DataService) {}

  @Get('data-sources')
  getDataSources(@Query() query: QueryDataSourcesDto) {
    return this.dataService.getDataSources(query);
  }

  @Get('data-sources/:id')
  getDataSource(@Param('id') id: string) {
    return this.dataService.getDataSource(id);
  }

  @Post('data-sources')
  createDataSource(@Body() payload: CreateDataSourceDto) {
    return this.dataService.createDataSource(payload);
  }

  @Put('data-sources/:id')
  updateDataSource(@Param('id') id: string, @Body() payload: UpdateDataSourceDto) {
    return this.dataService.updateDataSource(id, payload);
  }

  @Patch('data-sources/:id/toggle-status')
  toggleDataSourceStatus(@Param('id') id: string) {
    return this.dataService.toggleDataSourceStatus(id);
  }

  @Delete('data-sources/:id')
  deleteDataSource(@Param('id') id: string) {
    return this.dataService.deleteDataSource(id);
  }

  @Post('data-sources/test-connection')
  testConnection(@Body('sourceId') sourceId: string) {
    return this.dataService.testConnection(sourceId);
  }

  @Post('data-sources/:id/sync')
  syncDataSource(
    @Param('id') id: string,
    @Body('tableNames') tableNames?: string[],
  ) {
    return this.dataService.syncDataSource(id, tableNames);
  }
  @Post('data-sources/upload')
  @UseInterceptors(FileInterceptor('file', {
    storage: diskStorage({
      destination: './uploads/data-sources',
      filename: (_req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
        cb(null, file.fieldname + '-' + uniqueSuffix + extname(file.originalname));
      },
    }),
    fileFilter: (_req, file, cb) => {
      const allowed = ['.xlsx', '.xls', '.csv'];
      const ext = extname(file.originalname).toLowerCase();
      if (allowed.includes(ext)) {
        cb(null, true);
      } else {
        cb(new Error('仅支持 .xlsx / .xls / .csv 格式'), false);
      }
    },
    limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
  }))
  uploadDataSource(
    @UploadedFile() file: any,
    @Body('sourceCode') sourceCode: string,
    @Body('sourceName') sourceName: string,
    @Body('sourceType') sourceType: string,
    @Body('connectionMode') connectionMode: string,
    @Body('syncMode') syncMode: string,
  ) {
    return this.dataService.createDataSourceWithFile({
      sourceCode,
      sourceName,
      sourceType,
      connectionMode,
      syncMode,
      filePath: file.path,
      fileName: file.originalname,
      fileSize: file.size,
    });
  }

  @Post('data-sources/cleanup-orphans')
  cleanupOrphanDatasets() {
    return this.dataService.cleanupOrphanDatasets();
  }

  @Get('datasets')
  getDatasets(@Query() query: QueryDatasetsDto) {
    return this.dataService.getDatasets(query);
  }

  @Get('datasets/:id')
  getDataset(@Param('id') id: string) {
    return this.dataService.getDataset(id);
  }

  @Post('datasets')
  createDataset(@Body() payload: CreateDatasetDto) {
    return this.dataService.createDataset(payload);
  }

  @Put('datasets/:id')
  updateDataset(@Param('id') id: string, @Body() payload: UpdateDatasetDto) {
    return this.dataService.updateDataset(id, payload);
  }

  @Patch('datasets/:id/toggle-status')
  toggleDatasetStatus(@Param('id') id: string) {
    return this.dataService.toggleDatasetStatus(id);
  }

  @Delete('datasets/:id')
  deleteDataset(@Param('id') id: string) {
    return this.dataService.deleteDataset(id);
  }

  @Get('datasets/:id/preview')
  previewDataset(
    @Param('id') id: string,
    @Query('tableName') tableName?: string,
    @Query('previewMode') previewMode?: string,
    @Query('pageNo') pageNo?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.dataService.previewDataset(id, tableName, { previewMode, pageNo: Number(pageNo), pageSize: Number(pageSize) });
  }

  @Post('datasets/:id/query')
  queryDataset(
    @Param('id') id: string,
    @Body() payload: Record<string, unknown>,
    @CurrentUser('userId') userId: string,
  ) {
    return this.dataService.queryDataset(id, { ...(payload || {}), userId } as any);
  }

  @Get('datasets/:id/full-data')
  getFullData(
    @Param('id') id: string,
    @Query('tableName') tableName?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @CurrentUser('userId') userId?: string,
  ) {
    return this.dataService.getFullData(
      id,
      tableName,
      page ? parseInt(page, 10) || 1 : 1,
      pageSize ? parseInt(pageSize, 10) || 500 : 500,
      userId,
    );
  }


  

  
  @Get('datasets/:id/stats')
  getDatasetStats(
    @Param('id') id: string,
    @Query('tableName') tableName?: string,
  ) {
    return this.dataService.getDatasetStats(id, tableName);
  }
@Get('datasets/:datasetId/fields')
  getDatasetFields(@Param('datasetId') datasetId: string) {
    return this.dataService.getDatasetFields(datasetId);
  }

  @Put('datasets/:datasetId/fields')
  updateDatasetFields(
    @Param('datasetId') datasetId: string,
    @Body() payload: UpdateDatasetFieldsDto,
  ) {
    return this.dataService.updateDatasetFields(datasetId, payload);
  }

  @Get('datasets/:datasetId/field-mappings')
  getFieldMappings(@Param('datasetId') datasetId: string) {
    return this.dataService.getFieldMappings(datasetId);
  }

  @Put('datasets/:datasetId/field-mappings')
  updateFieldMappings(
    @Param('datasetId') datasetId: string,
    @Body() payload: UpdateFieldMappingsDto,
  ) {
    return this.dataService.updateFieldMappings(datasetId, payload);
  }

  @Get('datasets/:datasetId/computed-fields')
  getComputedFields(@Param('datasetId') datasetId: string) {
    return this.dataService.getComputedFields(datasetId);
  }

  @Post('datasets/:datasetId/computed-fields')
  createComputedField(
    @Param('datasetId') datasetId: string,
    @Body() payload: CreateComputedFieldDto,
  ) {
    return this.dataService.createComputedField(datasetId, payload);
  }

  @Put('datasets/:datasetId/computed-fields/:id')
  updateComputedField(
    @Param('datasetId') _datasetId: string,
    @Param('id') id: string,
    @Body() payload: UpdateComputedFieldDto,
  ) {
    return this.dataService.updateComputedField(id, payload);
  }

  @Post('datasets/:datasetId/computed-fields/validate')
  validateComputedField(
    @Param('datasetId') _datasetId: string,
    @Body() payload: ValidateComputedFieldDto,
  ) {
    return this.dataService.validateComputedField(payload);
  }

  @Delete('datasets/:datasetId/computed-fields/:id')
  deleteComputedField(
    @Param('datasetId') _datasetId: string,
    @Param('id') id: string,
  ) {
    return this.dataService.deleteComputedField(id);
  }

  @Get('data-sync-tasks')
  getSyncTasks() {
    return this.dataService.getSyncTasks();
  }

  @Get('data-sync-tasks/:id')
  getSyncTask(@Param('id') id: string) {
    return this.dataService.getSyncTask(id);
  }
}

