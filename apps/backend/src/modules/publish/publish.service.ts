import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  CatalogEntity,
  CategoryEntity,
  CommonStatus,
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
    const scopeRules = await this.dashboardScopeRuleRepository.find({
      where: { dashboardId, status: CommonStatus.ACTIVE },
      order: { createdAt: 'ASC' },
    });

    return {
      dashboardId,
      catalogId: publish?.catalogId ?? 'catalog-ops',
      categoryId: publish?.categoryId ?? 'category-sales',
      isHomeRecommend: publish?.isHomeRecommend ?? false,
      sortWeight: publish?.sortWeight ?? 0,
      allowExport: publish?.allowExport ?? false,
      inheritDataRule: publish?.inheritDataRule ?? true,
      allowCrossDept: publish?.allowCrossDept ?? false,
      status: publish?.publishStatus ?? DashboardStatus.DRAFT,
      roleIds: scopeRules.filter((item) => item.subjectType === 'role').map((item) => item.subjectId),
      deptIds: scopeRules.filter((item) => item.subjectType === 'dept').map((item) => item.subjectId),
      userIds: scopeRules.filter((item) => item.subjectType === 'user').map((item) => item.subjectId),
    };
  }

  async savePublishConfig(dashboardId: string, payload: SavePublishConfigDto) {
    const dashboard = await this.ensureDashboard(dashboardId);

    const entity =
      (await this.dashboardPublishRepository.findOne({ where: { dashboardId } })) ??
      this.dashboardPublishRepository.create({
        dashboardId,
      });

    entity.catalogId = payload.catalogId ?? null;
    entity.categoryId = payload.categoryId ?? null;
    entity.isHomeRecommend = payload.isHomeRecommend ?? false;
    entity.sortWeight = payload.sortWeight ?? 0;
    entity.allowExport = payload.allowExport ?? dashboard.allowExport;
    entity.inheritDataRule = payload.inheritDataRule ?? true;
    entity.allowCrossDept = payload.allowCrossDept ?? false;
    entity.publishStatus =
      (payload.status as DashboardStatus | undefined) ??
      entity.publishStatus ??
      DashboardStatus.DRAFT;

    await this.dashboardPublishRepository.save(entity);
    // 使用 find + remove 避免 TypeORM 1.x 复合主键 delete 问题
    const scopeRules = await this.dashboardScopeRuleRepository.find({
      where: { dashboardId },
    });
    if (scopeRules.length) {
      await this.dashboardScopeRuleRepository.remove(scopeRules);
    }
    await this.saveScopeRules(dashboardId, 'role', payload.roleIds ?? []);
    await this.saveScopeRules(dashboardId, 'dept', payload.deptIds ?? []);
    await this.saveScopeRules(dashboardId, 'user', payload.userIds ?? []);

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
}
