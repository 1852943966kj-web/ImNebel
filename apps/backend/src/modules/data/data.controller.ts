import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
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
  @RequirePermission('data-source:manage')
  getDataSources(@Query() query: QueryDataSourcesDto) {
    return this.dataService.getDataSources(query);
  }

  @Get('data-sources/:id')
  @RequirePermission('data-source:manage')
  getDataSource(@Param('id') id: string) {
    return this.dataService.getDataSource(id);
  }

  @Post('data-sources')
  @RequirePermission('data-source:manage')
  createDataSource(@Body() payload: CreateDataSourceDto, @CurrentUser('userId') userId: string) {
    return this.dataService.createDataSource(payload, userId);
  }

  @Put('data-sources/:id')
  @RequirePermission('data-source:manage')
  updateDataSource(@Param('id') id: string, @Body() payload: UpdateDataSourceDto, @CurrentUser('userId') userId: string) {
    return this.dataService.updateDataSource(id, payload, userId);
  }

  @Patch('data-sources/:id/toggle-status')
  @RequirePermission('data-source:manage')
  toggleDataSourceStatus(@Param('id') id: string) {
    return this.dataService.toggleDataSourceStatus(id);
  }

  @Delete('data-sources/:id')
  @RequirePermission('data-source:manage')
  deleteDataSource(@Param('id') id: string, @CurrentUser('userId') userId: string) {
    return this.dataService.deleteDataSource(id, userId);
  }

  @Post('data-sources/test-connection')
  @RequirePermission('data-source:manage')
  testConnection(@Body('sourceId') sourceId: string) {
    return this.dataService.testConnection(sourceId);
  }

  @Post('data-sources/:id/sync')
  @RequirePermission('data-source:manage')
  syncDataSource(
    @Param('id') id: string,
    @Body('tableNames') tableNames?: string[],
    @CurrentUser('userId') userId?: string,
  ) {
    return this.dataService.syncDataSource(id, tableNames, userId);
  }
  @Post('data-sources/upload')
  @RequirePermission('data-source:manage')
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
    @CurrentUser('userId') userId: string,
  ) {
    if (!file?.path || !file?.originalname) {
      throw new BadRequestException('请上传数据源文件');
    }
    return this.dataService.createDataSourceWithFile({
      sourceCode,
      sourceName,
      sourceType,
      connectionMode,
      syncMode,
      filePath: file.path,
      fileName: file.originalname,
      fileSize: file.size,
    }, userId);
  }

  @Put('data-sources/:id/file')
  @RequirePermission('data-source:manage')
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
      if (allowed.includes(ext)) cb(null, true);
      else cb(new Error('仅支持 .xlsx / .xls / .csv 格式'), false);
    },
    limits: { fileSize: 50 * 1024 * 1024 },
  }))
  replaceDataSourceFile(
    @Param('id') id: string,
    @UploadedFile() file: any,
    @Body('sourceName') sourceName: string,
    @Body('connectionMode') connectionMode: string,
    @Body('syncMode') syncMode: string,
    @CurrentUser('userId') userId: string,
  ) {
    if (!file?.path || !file?.originalname) {
      throw new BadRequestException('请上传数据源文件');
    }
    return this.dataService.replaceDataSourceFile(id, {
      sourceName,
      connectionMode,
      syncMode,
      filePath: file.path,
      fileName: file.originalname,
      fileSize: file.size,
    }, userId);
  }

  @Post('data-sources/cleanup-orphans')
  @RequirePermission('data-source:manage')
  cleanupOrphanDatasets() {
    return this.dataService.cleanupOrphanDatasets();
  }

  @Get('datasets')
  @RequirePermission('dataset:view')
  getDatasets(@Query() query: QueryDatasetsDto) {
    return this.dataService.getDatasets(query);
  }

  @Get('datasets/:id')
  @RequirePermission('dataset:view')
  getDataset(@Param('id') id: string) {
    return this.dataService.getDataset(id);
  }

  @Post('datasets')
  @RequirePermission('dataset:create')
  createDataset(@Body() payload: CreateDatasetDto) {
    return this.dataService.createDataset(payload);
  }

  @Put('datasets/:id')
  @RequirePermission('dataset:edit')
  updateDataset(@Param('id') id: string, @Body() payload: UpdateDatasetDto) {
    return this.dataService.updateDataset(id, payload);
  }

  @Patch('datasets/:id/toggle-status')
  @RequirePermission('dataset:edit')
  toggleDatasetStatus(@Param('id') id: string) {
    return this.dataService.toggleDatasetStatus(id);
  }

  @Delete('datasets/:id')
  @RequirePermission('dataset:delete')
  deleteDataset(@Param('id') id: string) {
    return this.dataService.deleteDataset(id);
  }

  @Get('datasets/:id/preview')
  @RequirePermission('dataset:view')
  previewDataset(
    @Param('id') id: string,
    @Query('tableName') tableName?: string,
    @Query('previewMode') previewMode?: string,
    @Query('pageNo') pageNo?: string,
    @Query('pageSize') pageSize?: string,
    @CurrentUser('userId') userId?: string,
  ) {
    return this.dataService.previewDataset(id, tableName, { previewMode, pageNo: Number(pageNo), pageSize: Number(pageSize), userId });
  }

  @Post('datasets/:id/query')
  @RequirePermission('dataset:view')
  queryDataset(
    @Param('id') id: string,
    @Body() payload: Record<string, unknown>,
    @CurrentUser('userId') userId: string,
  ) {
    return this.dataService.queryDataset(id, { ...(payload || {}), userId } as any);
  }

  @Get('datasets/:id/full-data')
  @RequirePermission('dataset:view')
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
  @RequirePermission('dataset:view')
  getDatasetStats(
    @Param('id') id: string,
    @Query('tableName') tableName?: string,
  ) {
    return this.dataService.getDatasetStats(id, tableName);
  }
@Get('datasets/:datasetId/fields')
  @RequirePermission('dataset:view')
  getDatasetFields(@Param('datasetId') datasetId: string) {
    return this.dataService.getDatasetFields(datasetId);
  }

  @Put('datasets/:datasetId/fields')
  @RequirePermission('dataset:edit')
  updateDatasetFields(
    @Param('datasetId') datasetId: string,
    @Body() payload: UpdateDatasetFieldsDto,
  ) {
    return this.dataService.updateDatasetFields(datasetId, payload);
  }

  @Get('datasets/:datasetId/field-mappings')
  @RequirePermission('dataset:view')
  getFieldMappings(@Param('datasetId') datasetId: string) {
    return this.dataService.getFieldMappings(datasetId);
  }

  @Put('datasets/:datasetId/field-mappings')
  @RequirePermission('dataset:edit')
  updateFieldMappings(
    @Param('datasetId') datasetId: string,
    @Body() payload: UpdateFieldMappingsDto,
  ) {
    return this.dataService.updateFieldMappings(datasetId, payload);
  }

  @Get('datasets/:datasetId/computed-fields')
  @RequirePermission('dataset:view')
  getComputedFields(@Param('datasetId') datasetId: string) {
    return this.dataService.getComputedFields(datasetId);
  }

  @Post('datasets/:datasetId/computed-fields')
  @RequirePermission('dataset:edit')
  createComputedField(
    @Param('datasetId') datasetId: string,
    @Body() payload: CreateComputedFieldDto,
  ) {
    return this.dataService.createComputedField(datasetId, payload);
  }

  @Put('datasets/:datasetId/computed-fields/:id')
  @RequirePermission('dataset:edit')
  updateComputedField(
    @Param('datasetId') _datasetId: string,
    @Param('id') id: string,
    @Body() payload: UpdateComputedFieldDto,
  ) {
    return this.dataService.updateComputedField(id, payload);
  }

  @Post('datasets/:datasetId/computed-fields/validate')
  @RequirePermission('dataset:edit')
  validateComputedField(
    @Param('datasetId') _datasetId: string,
    @Body() payload: ValidateComputedFieldDto,
  ) {
    return this.dataService.validateComputedField(payload);
  }

  @Delete('datasets/:datasetId/computed-fields/:id')
  @RequirePermission('dataset:edit')
  deleteComputedField(
    @Param('datasetId') _datasetId: string,
    @Param('id') id: string,
  ) {
    return this.dataService.deleteComputedField(id);
  }

  @Get('data-sync-tasks')
  @RequirePermission('data-source:manage')
  getSyncTasks() {
    return this.dataService.getSyncTasks();
  }

  @Get('data-sync-tasks/:id')
  @RequirePermission('data-source:manage')
  getSyncTask(@Param('id') id: string) {
    return this.dataService.getSyncTask(id);
  }
}
