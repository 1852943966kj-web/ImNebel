import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import * as XLSX from 'xlsx';
import {
  CommonStatus,
  DashboardAccessRuleEntity,
  DashboardExportRecordEntity,
  DashboardPublishEntity,
  DashboardScopeRuleEntity,
  OperationLogEntity,
  DashboardStatus,
  SyncTaskStatus,
  RoleEntity,
  UserEntity,
  UserRoleRelEntity,
} from '../../database';
import { DashboardService } from '../dashboard/dashboard.service';
import { evaluateDashboardPublishAccess, PublishAccessDecision } from '../publish/publish-access.helper';

const EXPORT_CONTENT_TYPES: Record<string, string> = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const SUPPORTED_EXPORT_FORMATS = new Set(Object.keys(EXPORT_CONTENT_TYPES));

@Injectable()
export class ExportService {
  constructor(
    @InjectRepository(DashboardExportRecordEntity)
    private readonly exportRecordRepository: Repository<DashboardExportRecordEntity>,
    private readonly dashboardService: DashboardService,
    @InjectRepository(DashboardPublishEntity)
    private readonly dashboardPublishRepository?: Repository<DashboardPublishEntity>,
    @InjectRepository(DashboardScopeRuleEntity)
    private readonly dashboardScopeRuleRepository?: Repository<DashboardScopeRuleEntity>,
    @InjectRepository(DashboardAccessRuleEntity)
    private readonly dashboardAccessRuleRepository?: Repository<DashboardAccessRuleEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository?: Repository<UserEntity>,
    @InjectRepository(UserRoleRelEntity)
    private readonly userRoleRelRepository?: Repository<UserRoleRelEntity>,
    @Optional()
    @InjectRepository(OperationLogEntity)
    private readonly operationLogRepository?: Repository<OperationLogEntity>,
    @Optional()
    @InjectRepository(RoleEntity)
    private readonly roleRepository?: Repository<RoleEntity>,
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
    const exportFormat = this.normalizeExportFormat(format);
    const accessDecision = await this.ensureDashboardExportVisible(userId, dashboardId);

    try {
      const preview = await this.dashboardService.previewDashboard(dashboardId, {
        ...(filters ?? {}),
        userId,
        accessContext: 'export',
        dataRuleMode: accessDecision.dataRuleMode,
      } as any);
      const components = Array.isArray(preview?.components) ? preview.components : [];
      const fileName = this.buildExportFileName(dashboardId, exportFormat);

      const record = this.exportRecordRepository.create({
        userId,
        dashboardId,
        exportType: exportFormat,
        exportScope: {
          ...(filters ?? {}),
          rowPermissionApplied: true,
          previewComponentCount: components.length,
          exportedComponents: this.serializeComponentsForExport(components),
          exportedAt: new Date().toISOString(),
        },
        fileName,
        status: SyncTaskStatus.SUCCESS,
      });

      const savedRecord = await this.exportRecordRepository.save(record);
      const recordId = savedRecord?.id ?? record.id;

      return {
        id: recordId,
        message: '导出任务已按当前用户权限生成',
        status: SyncTaskStatus.SUCCESS,
        componentCount: components.length,
        fileName,
        downloadUrl: this.buildDownloadUrl(recordId),
      };
    } catch (error: any) {
      const record = this.exportRecordRepository.create({
        userId,
        dashboardId,
        exportType: exportFormat,
        exportScope: filters ?? {},
        status: SyncTaskStatus.FAILED,
        errorMessage: error?.message || '导出失败',
      });

      await this.exportRecordRepository.save(record);

      return {
        id: record.id,
        message: error?.message || '导出失败',
        status: SyncTaskStatus.FAILED,
      };
    }
  }

  async getExportRecord(userId: string, recordId: string) {
    return this.exportRecordRepository.findOne({ where: { id: recordId, userId } });
  }

  async buildExportDownload(userId: string, recordId: string) {
    const record = await this.getExportRecord(userId, recordId);
    if (!record) throw new NotFoundException('导出记录不存在');
    if (record.status !== SyncTaskStatus.SUCCESS) {
      throw new BadRequestException('导出任务未成功，不能下载');
    }

    const exportFormat = this.normalizeExportFormat(record.exportType);
    const components = Array.isArray(record.exportScope?.exportedComponents)
      ? record.exportScope.exportedComponents
      : [];
    const fileName = record.fileName ?? this.buildExportFileName(record.dashboardId, exportFormat);
    await this.writeOperationLog(userId, 'export', 'download', 'export_record', record.id, fileName, {
      dashboardId: record.dashboardId,
      exportType: exportFormat,
    });

    return {
      fileName,
      contentType: EXPORT_CONTENT_TYPES[exportFormat],
      buffer: this.buildExportBuffer(exportFormat, components),
    };
  }

  private async ensureDashboardExportVisible(userId: string, dashboardId: string) {
    const defaultDecision: PublishAccessDecision = {
      visible: true,
      exportAllowed: true,
      inheritDataRule: true,
      dataRuleMode: 'inherit',
    };
    if (
      !this.dashboardPublishRepository ||
      !this.dashboardScopeRuleRepository ||
      !this.dashboardAccessRuleRepository ||
      !this.userRepository ||
      !this.userRoleRelRepository
    ) {
      return defaultDecision;
    }

    const publish = await this.dashboardPublishRepository.findOne({
      where: { dashboardId, publishStatus: DashboardStatus.PUBLISHED },
    } as any);
    if (!publish) throw new ForbiddenException('看板未发布，不能导出');
    if (!publish.allowExport) throw new ForbiddenException('该看板不允许导出');

    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user || user.status !== CommonStatus.ACTIVE) {
      throw new ForbiddenException('用户不存在或已停用，不能导出');
    }

    const roleRels = await this.userRoleRelRepository.find({ where: { userId } });
    const relatedRoleIds = [...new Set(roleRels.map((rel) => rel.roleId).filter(Boolean))];
    const activeRoles = this.roleRepository && relatedRoleIds.length
      ? await this.roleRepository.find({
          where: { id: In(relatedRoleIds), status: CommonStatus.ACTIVE },
        } as any)
      : [];

    const [scopeRules, accessRules] = await Promise.all([
      this.dashboardScopeRuleRepository.find({ where: { dashboardId, status: CommonStatus.ACTIVE } }),
      this.dashboardAccessRuleRepository.find({ where: { dashboardId, status: CommonStatus.ACTIVE } }),
    ]);
    const decision = evaluateDashboardPublishAccess({
      publish,
      scopeRules,
      accessRules,
      requireExport: true,
      user: {
        userId,
        deptId: user.deptId,
        roleIds: activeRoles.map((role) => role.id),
      },
    });
    if (!decision.visible) {
      if (decision.reason === 'export_disabled') throw new ForbiddenException('该看板不允许导出');
      throw new ForbiddenException('当前用户无权导出该看板');
    }
    return decision;
  }

  private normalizeOperatorUserId(operatorUserId?: string) {
    return String(operatorUserId || '').trim() || 'system';
  }

  private async writeOperationLog(
    operatorUserId: string | undefined,
    moduleCode: string,
    actionCode: string,
    objectType: string,
    objectId: string | null,
    objectName: string | null,
    requestSnapshot: Record<string, unknown> = {},
  ) {
    if (!this.operationLogRepository) return;
    await this.operationLogRepository.save(this.operationLogRepository.create({
      operatorUserId: this.normalizeOperatorUserId(operatorUserId),
      moduleCode,
      actionCode,
      objectType,
      objectId,
      objectName,
      resultStatus: 'success',
      requestSnapshot,
    }));
  }

  private normalizeExportFormat(format: string) {
    const normalized = String(format ?? '').trim().toLowerCase();
    if (!SUPPORTED_EXPORT_FORMATS.has(normalized)) {
      throw new BadRequestException(`不支持的导出格式: ${format || '空'}`);
    }
    return normalized;
  }

  private buildExportFileName(dashboardId: string, format: string) {
    return `dashboard-${dashboardId}-${Date.now()}.${format}`;
  }

  private buildDownloadUrl(recordId: string) {
    return `/api/portal/export-records/${recordId}/download`;
  }

  private serializeComponentsForExport(components: unknown[]) {
    return JSON.parse(JSON.stringify(components));
  }

  private buildExportBuffer(format: string, components: any[]) {
    if (format === 'csv') {
      return Buffer.from(this.buildCsvContent(components), 'utf8');
    }

    return this.buildXlsxBuffer(components);
  }

  private buildCsvContent(components: any[]) {
    const rows = this.flattenComponentsToRows(components);
    const sheet = XLSX.utils.json_to_sheet(rows.length ? rows : [{ message: '无可导出数据' }]);
    return XLSX.utils.sheet_to_csv(sheet);
  }

  private buildXlsxBuffer(components: any[]) {
    const workbook = XLSX.utils.book_new();
    const exportComponents = components.length ? components : [{ title: '导出结果', rows: [{ message: '无可导出数据' }] }];
    const usedNames = new Set<string>();

    exportComponents.forEach((component, index) => {
      const rows = this.componentRows(component);
      const sheet = XLSX.utils.json_to_sheet(rows.length ? rows : [{ message: '无可导出数据' }]);
      XLSX.utils.book_append_sheet(workbook, sheet, this.uniqueSheetName(component?.title || component?.componentCode || `Sheet${index + 1}`, usedNames));
    });

    return XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' }) as Buffer;
  }

  private flattenComponentsToRows(components: any[]) {
    return components.flatMap((component, index) =>
      this.componentRows(component).map((row) => ({
        component: component?.title || component?.componentCode || `component_${index + 1}`,
        ...row,
      })),
    );
  }

  private componentRows(component: any) {
    if (Array.isArray(component?.rows)) return component.rows;
    if (Array.isArray(component?.data)) return component.data;
    if (Array.isArray(component?.series)) return this.seriesRows(component.series, component?.categories);
    return [{ payload: JSON.stringify(component ?? {}) }];
  }

  private seriesRows(series: any[], categories?: unknown[]) {
    const maxLength = Math.max(...series.map((item) => (Array.isArray(item?.data) ? item.data.length : 0)), 0);
    return Array.from({ length: maxLength }, (_, index) => {
      const row: Record<string, unknown> = { category: Array.isArray(categories) ? categories[index] : index + 1 };
      series.forEach((item, seriesIndex) => {
        row[item?.name || `series_${seriesIndex + 1}`] = Array.isArray(item?.data) ? item.data[index] : undefined;
      });
      return row;
    });
  }

  private uniqueSheetName(value: string, usedNames: Set<string>) {
    const baseName = String(value).replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Sheet';
    let sheetName = baseName;
    let index = 1;
    while (usedNames.has(sheetName)) {
      const suffix = `_${index++}`;
      sheetName = `${baseName.slice(0, 31 - suffix.length)}${suffix}`;
    }
    usedNames.add(sheetName);
    return sheetName;
  }
}
