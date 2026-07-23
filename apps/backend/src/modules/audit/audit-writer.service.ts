import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Optional } from '@nestjs/common';
import { Repository } from 'typeorm';
import {
  DataSyncLogEntity,
  DashboardPublishLogEntity,
  OperationLogEntity,
  PermissionChangeLogEntity,
  UserEntity,
} from '../../database';
import { AuditRequestContext } from '../../common/audit/audit-request-context';

type AuditActor = { id: string; name?: string | null };
type AuditLabel = { code: string; name: string };
type AuditTarget = { type: string; id?: string | null; name?: string | null };
type AuditResult = 'success' | 'failure' | string;

type AuditBaseInput = {
  operator: AuditActor;
  action: AuditLabel;
  target: AuditTarget;
  sourceIp?: string | null;
  result: AuditResult;
  failureReason?: string | null;
  requestId?: string | null;
};

export type WriteOperationAuditInput = AuditBaseInput & {
  module: AuditLabel;
  details?: Record<string, unknown>;
};

export type WritePermissionAuditInput = AuditBaseInput & {
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
};

export type WritePublishAuditInput = AuditBaseInput & {
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
};

export type WriteDataSyncAuditInput = AuditBaseInput & {
  sourceId?: string | null;
  datasetId?: string | null;
  taskId?: string | null;
  details?: Record<string, unknown>;
};

const REDACTED = '[REDACTED]';
const SENSITIVE_KEY_PATTERN = /(password|token|secret|credential|accessKey|access_key|apiKey|api_key|privateKey|private_key|secretKey|secret_key)/i;

@Injectable()
export class AuditWriterService {
  constructor(
    @InjectRepository(OperationLogEntity)
    private readonly operationLogRepository: Repository<OperationLogEntity>,
    @InjectRepository(PermissionChangeLogEntity)
    private readonly permissionChangeLogRepository: Repository<PermissionChangeLogEntity>,
    @InjectRepository(DashboardPublishLogEntity)
    private readonly publishLogRepository: Repository<DashboardPublishLogEntity>,
    @InjectRepository(DataSyncLogEntity)
    private readonly dataSyncLogRepository: Repository<DataSyncLogEntity>,
    @Optional() @InjectRepository(UserEntity)
    private readonly userRepository?: Repository<UserEntity>,
    @Optional()
    private readonly requestContext?: AuditRequestContext,
  ) {}

  async writeOperation(input: WriteOperationAuditInput) {
    const context = await this.enrich(input);
    const entity = this.operationLogRepository.create({
      operatorUserId: input.operator.id,
      operatorUserName: context.operatorName,
      moduleCode: input.module.code,
      moduleName: input.module.name,
      actionCode: input.action.code,
      actionName: input.action.name,
      objectType: input.target.type,
      objectId: this.idOrNull(input.target.id),
      objectName: this.nameOrNull(input.target.name),
      sourceIp: this.idOrNull(context.sourceIp),
      resultStatus: input.result,
      failureReason: this.idOrNull(input.failureReason),
      requestId: this.idOrNull(context.requestId),
      requestSnapshot: this.redact(input.details ?? {}),
    } as Partial<OperationLogEntity>);
    return this.operationLogRepository.save(entity);
  }

  async writePermissionChange(input: WritePermissionAuditInput) {
    const context = await this.enrich(input);
    const entity = this.permissionChangeLogRepository.create({
      operatorUserId: input.operator.id,
      operatorUserName: context.operatorName,
      changeType: input.action.code,
      actionName: input.action.name,
      targetType: input.target.type,
      targetId: this.idOrNull(input.target.id) ?? '',
      targetName: this.nameOrNull(input.target.name),
      beforeSnapshot: this.redact(input.before ?? {}),
      afterSnapshot: this.redact(input.after ?? {}),
      sourceIp: this.idOrNull(context.sourceIp),
      resultStatus: input.result,
      failureReason: this.idOrNull(input.failureReason),
      requestId: this.idOrNull(context.requestId),
    } as Partial<PermissionChangeLogEntity>);
    return this.permissionChangeLogRepository.save(entity);
  }

  async writePublish(input: WritePublishAuditInput) {
    const context = await this.enrich(input);
    const entity = this.publishLogRepository.create({
      dashboardId: this.idOrNull(input.target.id) ?? '',
      operatorUserId: input.operator.id,
      operatorUserName: context.operatorName,
      actionType: input.action.code,
      actionName: input.action.name,
      targetName: this.nameOrNull(input.target.name),
      beforeSnapshot: this.redact(input.before ?? {}),
      afterSnapshot: this.redact(input.after ?? {}),
      sourceIp: this.idOrNull(context.sourceIp),
      resultStatus: input.result,
      failureReason: this.idOrNull(input.failureReason),
      requestId: this.idOrNull(context.requestId),
    } as Partial<DashboardPublishLogEntity>);
    return this.publishLogRepository.save(entity);
  }

  async writeDataSync(input: WriteDataSyncAuditInput) {
    const context = await this.enrich(input);
    const redactedDetails = this.redact(input.details ?? {});
    const entity = this.dataSyncLogRepository.create({
      sourceId: this.idOrNull(input.sourceId) ?? this.idOrNull(input.target.id) ?? '',
      datasetId: this.idOrNull(input.datasetId),
      taskId: this.idOrNull(input.taskId),
      operatorUserId: input.operator.id,
      operatorUserName: context.operatorName,
      actionCode: input.action.code,
      actionName: input.action.name,
      targetName: this.nameOrNull(input.target.name),
      sourceIp: this.idOrNull(context.sourceIp),
      resultStatus: input.result,
      failureReason: this.idOrNull(input.failureReason),
      requestId: this.idOrNull(context.requestId),
      summary: typeof redactedDetails.summary === 'string' ? redactedDetails.summary : null,
      detailSnapshot: redactedDetails,
    } as Partial<DataSyncLogEntity> & { detailSnapshot?: unknown });
    return this.dataSyncLogRepository.save(entity);
  }

  private idOrNull(value: unknown) {
    const text = String(value ?? '').trim();
    return text || null;
  }

  private async enrich(input: AuditBaseInput) {
    const suppliedName = this.nameOrNull(input.operator.name);
    const shouldResolve = !suppliedName || suppliedName === input.operator.id;
    const user = shouldResolve && this.userRepository
      ? await this.userRepository.findOne({ where: { id: input.operator.id }, select: ['id', 'username'] })
      : null;
    const context = this.requestContext?.get();
    return {
      operatorName: this.nameOrNull(user?.username ?? suppliedName ?? input.operator.id),
      sourceIp: input.sourceIp ?? context?.sourceIp ?? null,
      requestId: input.requestId ?? context?.requestId ?? null,
    };
  }

  private nameOrNull(value: unknown) {
    const text = String(value ?? '').trim();
    return text || null;
  }

  private redact(value: unknown): any {
    if (Array.isArray(value)) return value.map((item) => this.redact(item));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entryValue]) => [
        key,
        SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : this.redact(entryValue),
      ]),
    );
  }
}
