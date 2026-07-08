import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between } from 'typeorm';
import {
  OperationLogEntity,
  PermissionChangeLogEntity,
  DashboardPublishLogEntity,
  DataSyncLogEntity,
} from '../../database';
import { QueryAuditLogDto } from './dto/query-audit-log.dto';

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(OperationLogEntity)
    private readonly operationLogRepository: Repository<OperationLogEntity>,
    @InjectRepository(PermissionChangeLogEntity)
    private readonly permissionChangeLogRepository: Repository<PermissionChangeLogEntity>,
    @InjectRepository(DashboardPublishLogEntity)
    private readonly publishLogRepository: Repository<DashboardPublishLogEntity>,
    @InjectRepository(DataSyncLogEntity)
    private readonly dataSyncLogRepository: Repository<DataSyncLogEntity>,
  ) {}

  async getOperationLogs(query: QueryAuditLogDto) {
    const { pageNo = 1, pageSize = 20, startTime, endTime, userId, module, actionType, status } = query;

    const where: Record<string, unknown> = {};
    if (userId) where.operatorUserId = userId;
    if (module) where.moduleCode = module;
    if (actionType) where.actionCode = actionType;
    if (status) where.resultStatus = status;
    if (startTime && endTime) {
      where.createdAt = Between(new Date(startTime), new Date(endTime));
    }

    const [list, total] = await this.operationLogRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (pageNo - 1) * pageSize,
      take: pageSize,
    });

    return { list, total, pageNo, pageSize };
  }

  async getOperationLogDetail(id: string) {
    return this.operationLogRepository.findOne({ where: { id } });
  }

  async getPermissionChangeLogs(query: QueryAuditLogDto) {
    const { pageNo = 1, pageSize = 20, startTime, endTime, userId, actionType } = query;

    const where: Record<string, unknown> = {};
    if (userId) where.operatorUserId = userId;
    if (actionType) where.changeType = actionType;
    if (startTime && endTime) {
      where.createdAt = Between(new Date(startTime), new Date(endTime));
    }

    const [list, total] = await this.permissionChangeLogRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (pageNo - 1) * pageSize,
      take: pageSize,
    });

    return { list, total, pageNo, pageSize };
  }

  async getPublishLogs(query: QueryAuditLogDto) {
    const { pageNo = 1, pageSize = 20, startTime, endTime, userId, actionType, status } = query;

    const where: Record<string, unknown> = {};
    if (userId) where.operatorUserId = userId;
    if (actionType) where.actionType = actionType;
    if (status) where.resultStatus = status;
    if (startTime && endTime) {
      where.createdAt = Between(new Date(startTime), new Date(endTime));
    }

    const [list, total] = await this.publishLogRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (pageNo - 1) * pageSize,
      take: pageSize,
    });

    return { list, total, pageNo, pageSize };
  }

  async getSyncLogs(query: QueryAuditLogDto) {
    const { pageNo = 1, pageSize = 20, startTime, endTime, userId, status } = query;

    const where: Record<string, unknown> = {};
    if (userId) where.operatorUserId = userId;
    if (status) where.resultStatus = status;
    if (startTime && endTime) {
      where.createdAt = Between(new Date(startTime), new Date(endTime));
    }

    const [list, total] = await this.dataSyncLogRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (pageNo - 1) * pageSize,
      take: pageSize,
    });

    return { list, total, pageNo, pageSize };
  }
}
