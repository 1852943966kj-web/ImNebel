import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  CatalogEntity,
  CategoryEntity,
  CommonStatus,
  DashboardAccessRuleEntity,
  DashboardEntity,
  DashboardPublishEntity,
  DashboardPublishLogEntity,
  DashboardScopeRuleEntity,
  DashboardStatus,
} from '../../database';
import { SavePublishConfigDto } from './dto/save-publish-config.dto';

@Injectable()
export class PublishService {
  constructor(
    @InjectRepository(CatalogEntity)
    private readonly catalogRepository: Repository<CatalogEntity>,
    @InjectRepository(CategoryEntity)
    private readonly categoryRepository: Repository<CategoryEntity>,
    @InjectRepository(DashboardEntity)
    private readonly dashboardRepository: Repository<DashboardEntity>,
    @InjectRepository(DashboardPublishEntity)
    private readonly dashboardPublishRepository: Repository<DashboardPublishEntity>,
    @InjectRepository(DashboardScopeRuleEntity)
    private readonly dashboardScopeRuleRepository: Repository<DashboardScopeRuleEntity>,
    @InjectRepository(DashboardAccessRuleEntity)
    private readonly dashboardAccessRuleRepository: Repository<DashboardAccessRuleEntity>,
    @InjectRepository(DashboardPublishLogEntity)
    private readonly publishLogRepository: Repository<DashboardPublishLogEntity>,
  ) {}

  async getCatalogs() {
    return this.catalogRepository.find({
      order: { sortNo: 'ASC', createdAt: 'ASC' },
    });
  }

  async getCategories() {
    return this.categoryRepository.find({
      order: { sortNo: 'ASC', createdAt: 'ASC' },
    });
  }

  async getPublishConfig(dashboardId: string) {
    await this.ensureDashboard(dashboardId);

    const publish = await this.dashboardPublishRepository.findOne({
      where: { dashboardId },
    });
    const [scopeRules, accessRules] = await Promise.all([
      this.dashboardScopeRuleRepository.find({
        where: { dashboardId, status: CommonStatus.ACTIVE },
        order: { createdAt: 'ASC' },
      }),
      this.dashboardAccessRuleRepository.find({
        where: { dashboardId, status: CommonStatus.ACTIVE },
        order: { createdAt: 'ASC' },
      }),
    ]);
    const visibleRules = this.mergeSubjectRules([...accessRules, ...scopeRules]);

    return {
      dashboardId,
      catalogId: publish?.catalogId ?? null,
      categoryId: publish?.categoryId ?? null,
      isHomeRecommend: publish?.isHomeRecommend ?? false,
      sortWeight: publish?.sortWeight ?? 0,
      allowExport: publish?.allowExport ?? false,
      inheritDataRule: publish?.inheritDataRule ?? true,
      allowCrossDept: publish?.allowCrossDept ?? false,
      status: publish?.publishStatus ?? DashboardStatus.DRAFT,
      roleIds: visibleRules.filter((item) => item.subjectType === 'role').map((item) => item.subjectId),
      deptIds: visibleRules.filter((item) => item.subjectType === 'dept').map((item) => item.subjectId),
      userIds: visibleRules.filter((item) => item.subjectType === 'user').map((item) => item.subjectId),
    };
  }

  async savePublishConfig(dashboardId: string, payload: SavePublishConfigDto) {
    const dashboard = await this.ensureDashboard(dashboardId);

    const entity =
      (await this.dashboardPublishRepository.findOne({ where: { dashboardId } })) ??
      this.dashboardPublishRepository.create({
        dashboardId,
      });

    entity.catalogId = this.normalizeBigintId(payload.catalogId);
    entity.categoryId = this.normalizeBigintId(payload.categoryId);
    entity.isHomeRecommend = payload.isHomeRecommend ?? false;
    entity.sortWeight = payload.sortWeight ?? 0;
    entity.allowExport = payload.allowExport ?? dashboard.allowExport;
    entity.inheritDataRule = payload.inheritDataRule ?? true;
    entity.allowCrossDept = payload.allowCrossDept ?? false;
    entity.publishStatus = entity.publishStatus ?? DashboardStatus.DRAFT;

    await this.dashboardPublishRepository.save(entity);
    // 使用 find + remove 避免 TypeORM 1.x 复合主键 delete 问题
    const scopeRules = await this.dashboardScopeRuleRepository.find({
      where: { dashboardId },
    });
    if (scopeRules.length) {
      await this.dashboardScopeRuleRepository.remove(scopeRules);
    }
    const accessRules = await this.dashboardAccessRuleRepository.find({
      where: { dashboardId },
    });
    if (accessRules.length) {
      await this.dashboardAccessRuleRepository.remove(accessRules);
    }
    await this.saveScopeRules(dashboardId, 'role', payload.roleIds ?? []);
    await this.saveScopeRules(dashboardId, 'dept', payload.deptIds ?? []);
    await this.saveScopeRules(dashboardId, 'user', payload.userIds ?? []);
    await this.saveAccessRules(dashboardId, 'role', payload.roleIds ?? []);
    await this.saveAccessRules(dashboardId, 'dept', payload.deptIds ?? []);
    await this.saveAccessRules(dashboardId, 'user', payload.userIds ?? []);

    return this.getPublishConfig(dashboardId);
  }

  async publishDashboard(dashboardId: string) {
    const dashboard = await this.ensureDashboard(dashboardId);
    const publish =
      (await this.dashboardPublishRepository.findOne({ where: { dashboardId } })) ??
      this.dashboardPublishRepository.create({
        dashboardId,
      });

    publish.publishStatus = DashboardStatus.PUBLISHED;
    publish.publishedAt = new Date();
    await this.dashboardPublishRepository.save(publish);

    dashboard.status = DashboardStatus.PUBLISHED;
    await this.dashboardRepository.save(dashboard);

    await this.publishLogRepository.save(
      this.publishLogRepository.create({
        dashboardId,
        operatorUserId: '0',
        actionType: 'publish',
        beforeSnapshot: {},
        afterSnapshot: { status: DashboardStatus.PUBLISHED, publishedAt: publish.publishedAt },
        resultStatus: 'success',
      }),
    );

    return {
      dashboardId,
      status: DashboardStatus.PUBLISHED,
      publishedAt: publish.publishedAt,
    };
  }

  async offlineDashboard(dashboardId: string) {
    const dashboard = await this.ensureDashboard(dashboardId);
    const publish =
      (await this.dashboardPublishRepository.findOne({ where: { dashboardId } })) ??
      this.dashboardPublishRepository.create({
        dashboardId,
      });

    publish.publishStatus = DashboardStatus.OFFLINE;
    await this.dashboardPublishRepository.save(publish);

    dashboard.status = DashboardStatus.OFFLINE;
    await this.dashboardRepository.save(dashboard);

    await this.publishLogRepository.save(
      this.publishLogRepository.create({
        dashboardId,
        operatorUserId: '0',
        actionType: 'offline',
        beforeSnapshot: { status: DashboardStatus.PUBLISHED },
        afterSnapshot: { status: DashboardStatus.OFFLINE },
        resultStatus: 'success',
      }),
    );

    return {
      dashboardId,
      status: DashboardStatus.OFFLINE,
    };
  }

  private async ensureDashboard(dashboardId: string) {
    const entity = await this.dashboardRepository.findOne({ where: { id: dashboardId } });
    if (!entity) throw new NotFoundException('看板不存在');
    return entity;
  }

  private normalizeBigintId(value?: string | null): string | null {
    const trimmed = String(value ?? '').trim();
    return /^\d+$/.test(trimmed) ? trimmed : null;
  }

  private mergeSubjectRules<T extends { subjectType: string; subjectId: string }>(rules: T[]) {
    const seen = new Set<string>();
    const result: T[] = [];
    for (const rule of rules) {
      const key = `${rule.subjectType}:${rule.subjectId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(rule);
    }
    return result;
  }

  private async saveScopeRules(
    dashboardId: string,
    subjectType: 'role' | 'dept' | 'user',
    subjectIds: string[],
  ) {
    const uniqueIds = [...new Set(subjectIds.filter(Boolean))];
    if (!uniqueIds.length) return;

    const entities = uniqueIds.map((subjectId) =>
      this.dashboardScopeRuleRepository.create({
        dashboardId,
        subjectType,
        subjectId,
        subjectName: null,
        status: CommonStatus.ACTIVE,
      }),
    );

    await this.dashboardScopeRuleRepository.save(entities);
  }

  private async saveAccessRules(
    dashboardId: string,
    subjectType: 'role' | 'dept' | 'user',
    subjectIds: string[],
  ) {
    const uniqueIds = [...new Set(subjectIds.filter(Boolean))];
    if (!uniqueIds.length) return;

    const entities = uniqueIds.map((subjectId) =>
      this.dashboardAccessRuleRepository.create({
        dashboardId,
        subjectType,
        subjectId,
        subjectName: null,
        status: CommonStatus.ACTIVE,
      }),
    );

    await this.dashboardAccessRuleRepository.save(entities);
  }
}
