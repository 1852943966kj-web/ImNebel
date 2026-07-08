import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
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

type PublishConfigRepositories = {
  dashboardPublishRepository: Repository<DashboardPublishEntity>;
  dashboardScopeRuleRepository: Repository<DashboardScopeRuleEntity>;
  dashboardAccessRuleRepository: Repository<DashboardAccessRuleEntity>;
};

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
    private readonly dataSource?: DataSource,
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

  async savePublishConfig(dashboardId: string, payload: SavePublishConfigDto, operatorUserId?: string) {
    const dashboard = await this.ensureDashboard(dashboardId);

    const saveConfig = (repositories: PublishConfigRepositories) =>
      this.persistPublishConfig(dashboardId, payload, dashboard, repositories);

    if (this.dataSource) {
      await this.dataSource.transaction(async (manager) =>
        saveConfig({
          dashboardPublishRepository: manager.getRepository(DashboardPublishEntity),
          dashboardScopeRuleRepository: manager.getRepository(DashboardScopeRuleEntity),
          dashboardAccessRuleRepository: manager.getRepository(DashboardAccessRuleEntity),
        }),
      );
    } else {
      await saveConfig(this.defaultPublishConfigRepositories());
    }

    await this.publishLogRepository.save(
      this.publishLogRepository.create({
        dashboardId,
        operatorUserId: this.normalizeOperatorUserId(operatorUserId),
        actionType: 'config_update',
        beforeSnapshot: {},
        afterSnapshot: {
          allowExport: payload.allowExport,
          inheritDataRule: payload.inheritDataRule,
          allowCrossDept: payload.allowCrossDept,
          roleIds: payload.roleIds ?? [],
          deptIds: payload.deptIds ?? [],
          userIds: payload.userIds ?? [],
        },
        resultStatus: 'success',
      }),
    );

    return this.getPublishConfig(dashboardId);
  }

  private async persistPublishConfig(
    dashboardId: string,
    payload: SavePublishConfigDto,
    dashboard: DashboardEntity,
    repositories: PublishConfigRepositories,
  ) {
    const entity =
      (await repositories.dashboardPublishRepository.findOne({ where: { dashboardId } })) ??
      repositories.dashboardPublishRepository.create({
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

    await repositories.dashboardPublishRepository.save(entity);
    // 使用 find + remove 避免 TypeORM 1.x 复合主键 delete 问题
    const scopeRules = await repositories.dashboardScopeRuleRepository.find({
      where: { dashboardId },
    });
    if (scopeRules.length) {
      await repositories.dashboardScopeRuleRepository.remove(scopeRules);
    }
    const accessRules = await repositories.dashboardAccessRuleRepository.find({
      where: { dashboardId },
    });
    if (accessRules.length) {
      await repositories.dashboardAccessRuleRepository.remove(accessRules);
    }
    await this.saveScopeRules(repositories.dashboardScopeRuleRepository, dashboardId, 'role', payload.roleIds ?? []);
    await this.saveScopeRules(repositories.dashboardScopeRuleRepository, dashboardId, 'dept', payload.deptIds ?? []);
    await this.saveScopeRules(repositories.dashboardScopeRuleRepository, dashboardId, 'user', payload.userIds ?? []);
    await this.saveAccessRules(repositories.dashboardAccessRuleRepository, dashboardId, 'role', payload.roleIds ?? []);
    await this.saveAccessRules(repositories.dashboardAccessRuleRepository, dashboardId, 'dept', payload.deptIds ?? []);
    await this.saveAccessRules(repositories.dashboardAccessRuleRepository, dashboardId, 'user', payload.userIds ?? []);
  }

  private defaultPublishConfigRepositories(): PublishConfigRepositories {
    return {
      dashboardPublishRepository: this.dashboardPublishRepository,
      dashboardScopeRuleRepository: this.dashboardScopeRuleRepository,
      dashboardAccessRuleRepository: this.dashboardAccessRuleRepository,
    };
  }

  async publishDashboard(dashboardId: string, operatorUserId: string = 'system') {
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
        operatorUserId: this.normalizeOperatorUserId(operatorUserId),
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

  async offlineDashboard(dashboardId: string, operatorUserId: string = 'system') {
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
        operatorUserId: this.normalizeOperatorUserId(operatorUserId),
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

  private normalizeOperatorUserId(operatorUserId?: string) {
    return String(operatorUserId || '').trim() || 'system';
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
    repository: Repository<DashboardScopeRuleEntity>,
    dashboardId: string,
    subjectType: 'role' | 'dept' | 'user',
    subjectIds: string[],
  ) {
    const uniqueIds = [...new Set(subjectIds.filter(Boolean))];
    if (!uniqueIds.length) return;

    const entities = uniqueIds.map((subjectId) =>
      repository.create({
        dashboardId,
        subjectType,
        subjectId,
        subjectName: null,
        status: CommonStatus.ACTIVE,
      }),
    );

    await repository.save(entities);
  }

  private async saveAccessRules(
    repository: Repository<DashboardAccessRuleEntity>,
    dashboardId: string,
    subjectType: 'role' | 'dept' | 'user',
    subjectIds: string[],
  ) {
    const uniqueIds = [...new Set(subjectIds.filter(Boolean))];
    if (!uniqueIds.length) return;

    const entities = uniqueIds.map((subjectId) =>
      repository.create({
        dashboardId,
        subjectType,
        subjectId,
        subjectName: null,
        status: CommonStatus.ACTIVE,
      }),
    );

    await repository.save(entities);
  }
}
