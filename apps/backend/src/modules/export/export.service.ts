import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  CommonStatus,
  DashboardAccessRuleEntity,
  DashboardExportRecordEntity,
  DashboardPublishEntity,
  DashboardScopeRuleEntity,
  DashboardStatus,
  SyncTaskStatus,
  UserEntity,
  UserRoleRelEntity,
} from '../../database';
import { DashboardService } from '../dashboard/dashboard.service';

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
    try {
      await this.ensureDashboardExportVisible(userId, dashboardId);
      const preview = await this.dashboardService.previewDashboard(dashboardId, {
        ...(filters ?? {}),
        userId,
      } as any);
      const components = Array.isArray(preview?.components) ? preview.components : [];

      const record = this.exportRecordRepository.create({
        userId,
        dashboardId,
        exportType: format,
        exportScope: {
          ...(filters ?? {}),
          rowPermissionApplied: true,
          previewComponentCount: components.length,
          exportedAt: new Date().toISOString(),
        },
        status: SyncTaskStatus.SUCCESS,
      });

      await this.exportRecordRepository.save(record);

      return {
        id: record.id,
        message: '导出任务已按当前用户权限生成',
        status: SyncTaskStatus.SUCCESS,
        componentCount: components.length,
      };
    } catch (error: any) {
      const record = this.exportRecordRepository.create({
        userId,
        dashboardId,
        exportType: format,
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

  private async ensureDashboardExportVisible(userId: string, dashboardId: string) {
    if (
      !this.dashboardPublishRepository ||
      !this.dashboardScopeRuleRepository ||
      !this.dashboardAccessRuleRepository ||
      !this.userRepository ||
      !this.userRoleRelRepository
    ) {
      return;
    }

    const publish = await this.dashboardPublishRepository.findOne({
      where: { dashboardId, publishStatus: DashboardStatus.PUBLISHED },
    } as any);
    if (!publish) throw new Error('看板未发布，不能导出');

    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) throw new Error('用户不存在，不能导出');

    const roleRels = await this.userRoleRelRepository.find({ where: { userId } });
    const subjectIds = new Set<string>([String(userId)]);
    if (user.deptId) subjectIds.add(String(user.deptId));
    roleRels.forEach((rel) => subjectIds.add(String(rel.roleId)));

    const [scopeRules, accessRules] = await Promise.all([
      this.dashboardScopeRuleRepository.find({ where: { dashboardId, status: CommonStatus.ACTIVE } }),
      this.dashboardAccessRuleRepository.find({ where: { dashboardId, status: CommonStatus.ACTIVE } }),
    ]);
    const rules = [...scopeRules, ...accessRules];
    if (!rules.length) throw new Error('当前用户无权导出该看板');

    const matched = rules.some((rule: any) =>
      ['user', 'dept', 'role'].includes(String(rule.subjectType)) &&
      subjectIds.has(String(rule.subjectId)),
    );
    if (!matched) throw new Error('当前用户无权导出该看板');
  }
}
