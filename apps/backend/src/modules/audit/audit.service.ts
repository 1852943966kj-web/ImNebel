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

const HISTORY_NAME_UNAVAILABLE = '历史名称不可用';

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
    const { pageNo = 1, pageSize = 20, startTime, endTime, userId, requestId, module, actionType, status } = query;

    const where: Record<string, unknown> = {};
    if (userId) where.operatorUserId = userId;
    if (requestId) where.requestId = requestId;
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

    return {
      list: list.map((item) => this.toOperationAuditItem(item)),
      total,
      pageNo,
      pageSize,
    };
  }

  async getOperationLogDetail(id: string) {
    const entity = await this.operationLogRepository.findOne({ where: { id } });
    return entity ? this.toOperationAuditItem(entity) : null;
  }

  async getPermissionChangeLogs(query: QueryAuditLogDto) {
    const { pageNo = 1, pageSize = 20, startTime, endTime, userId, requestId, actionType, status } = query;

    const where: Record<string, unknown> = {};
    if (userId) where.operatorUserId = userId;
    if (requestId) where.requestId = requestId;
    if (actionType) where.changeType = actionType;
    if (status) where.resultStatus = status;
    if (startTime && endTime) {
      where.createdAt = Between(new Date(startTime), new Date(endTime));
    }

    const [list, total] = await this.permissionChangeLogRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (pageNo - 1) * pageSize,
      take: pageSize,
    });

    return {
      list: list.map((item) => this.toPermissionAuditItem(item)),
      total,
      pageNo,
      pageSize,
    };
  }

  async getPublishLogs(query: QueryAuditLogDto) {
    const { pageNo = 1, pageSize = 20, startTime, endTime, userId, requestId, actionType, status } = query;

    const where: Record<string, unknown> = {};
    if (userId) where.operatorUserId = userId;
    if (requestId) where.requestId = requestId;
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

    return {
      list: list.map((item) => this.toPublishAuditItem(item)),
      total,
      pageNo,
      pageSize,
    };
  }

  async getSyncLogs(query: QueryAuditLogDto) {
    const { pageNo = 1, pageSize = 20, startTime, endTime, userId, requestId, actionType, status } = query;

    const where: Record<string, unknown> = {};
    if (userId) where.operatorUserId = userId;
    if (requestId) where.requestId = requestId;
    if (actionType) where.actionCode = actionType;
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

    return {
      list: list.map((item) => this.toSyncAuditItem(item)),
      total,
      pageNo,
      pageSize,
    };
  }

  private toOperationAuditItem(entity: OperationLogEntity) {
    return {
      id: entity.id,
      operatorId: entity.operatorUserId,
      operatorName: this.nameOrFallback(entity.operatorUserName),
      moduleCode: entity.moduleCode,
      moduleName: this.nameOrFallback(entity.moduleName),
      actionCode: entity.actionCode,
      actionName: this.nameOrFallback(entity.actionName),
      targetType: entity.objectType,
      targetId: entity.objectId,
      targetName: this.nameOrFallback(entity.objectName),
      sourceIp: entity.sourceIp ?? null,
      resultStatus: entity.resultStatus,
      failureReason: entity.failureReason ?? null,
      requestId: entity.requestId ?? null,
      detail: entity.requestSnapshot ?? {},
      createdAt: this.isoDate(entity.createdAt),
    };
  }

  private toPermissionAuditItem(entity: PermissionChangeLogEntity) {
    return {
      id: entity.id,
      operatorId: entity.operatorUserId,
      operatorName: this.nameOrFallback(entity.operatorUserName),
      moduleCode: 'permission',
      moduleName: '权限中心',
      actionCode: entity.changeType,
      actionName: this.nameOrFallback(entity.actionName),
      targetType: entity.targetType,
      targetId: entity.targetId,
      targetName: this.nameOrFallback(entity.targetName),
      sourceIp: entity.sourceIp ?? null,
      resultStatus: entity.resultStatus ?? 'success',
      failureReason: entity.failureReason ?? null,
      requestId: entity.requestId ?? null,
      detail: {
        before: entity.beforeSnapshot ?? {},
        after: entity.afterSnapshot ?? {},
      },
      createdAt: this.isoDate(entity.createdAt),
    };
  }

  private toPublishAuditItem(entity: DashboardPublishLogEntity) {
    return {
      id: entity.id,
      operatorId: entity.operatorUserId,
      operatorName: this.nameOrFallback(entity.operatorUserName),
      moduleCode: 'publish',
      moduleName: '发布中心',
      actionCode: entity.actionType,
      actionName: this.nameOrFallback(entity.actionName),
      targetType: 'dashboard',
      targetId: entity.dashboardId,
      targetName: this.nameOrFallback(entity.targetName),
      sourceIp: entity.sourceIp ?? null,
      resultStatus: entity.resultStatus,
      failureReason: entity.failureReason ?? null,
      requestId: entity.requestId ?? null,
      detail: {
        before: entity.beforeSnapshot ?? {},
        after: entity.afterSnapshot ?? {},
      },
      createdAt: this.isoDate(entity.createdAt),
    };
  }

  private toSyncAuditItem(entity: DataSyncLogEntity) {
    return {
      id: entity.id,
      operatorId: entity.operatorUserId,
      operatorName: this.nameOrFallback(entity.operatorUserName),
      moduleCode: 'data',
      moduleName: '数据中心',
      actionCode: entity.actionCode ?? 'sync',
      actionName: this.nameOrFallback(entity.actionName),
      targetType: 'data_source',
      targetId: entity.sourceId,
      targetName: this.nameOrFallback(entity.targetName),
      sourceIp: entity.sourceIp ?? null,
      resultStatus: entity.resultStatus,
      failureReason: entity.failureReason ?? null,
      requestId: entity.requestId ?? null,
      detail: {
        summary: entity.summary,
        datasetId: entity.datasetId,
        taskId: entity.taskId,
        ...(entity.detailSnapshot ?? {}),
      },
      createdAt: this.isoDate(entity.createdAt),
    };
  }

  private nameOrFallback(value: unknown) {
    const text = String(value ?? '').trim();
    return text || HISTORY_NAME_UNAVAILABLE;
  }

  private isoDate(value: unknown) {
    if (value instanceof Date) return value.toISOString();
    return String(value ?? '');
  }
}
