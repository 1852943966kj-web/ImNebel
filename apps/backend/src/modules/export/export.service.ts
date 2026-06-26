import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DashboardExportRecordEntity, SyncTaskStatus } from '../../database';

@Injectable()
export class ExportService {
  constructor(
    @InjectRepository(DashboardExportRecordEntity)
    private readonly exportRecordRepository: Repository<DashboardExportRecordEntity>,
  ) {}

  async getExportRecords(userId: string, pageNo: number = 1, pageSize: number = 20) {
    const [list, total] = await this.exportRecordRepository.findAndCount({
      where: { userId },
      order: { createdAt: 'DESC' },
      skip: (pageNo - 1) * pageSize,
      take: pageSize,
    });

    return { list, total, pageNo, pageSize };
  }

  async createExportTask(
    userId: string,
    dashboardId: string,
    format: string,
    filters?: Record<string, unknown>,
  ) {
    const record = this.exportRecordRepository.create({
      userId,
      dashboardId,
      exportType: format,
      exportScope: filters ?? {},
      status: SyncTaskStatus.RUNNING,
    });

    await this.exportRecordRepository.save(record);

    return {
      id: record.id,
      message: '导出任务已创建，V1阶段使用前端导出',
      status: SyncTaskStatus.RUNNING,
    };
  }

  async getExportRecord(recordId: string) {
    return this.exportRecordRepository.findOne({ where: { id: recordId } });
  }
}
