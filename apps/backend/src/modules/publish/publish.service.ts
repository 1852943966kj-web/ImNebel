import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import type { DashboardPublishSummary } from '@sanqingqi/schemas';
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
import { DashboardPublishBundleService, DashboardPublishCandidate } from './dashboard-publish-bundle.service';
import { DashboardRevisionService } from '../dashboard-revision/dashboard-revision.service';
import { AuditWriterService } from '../audit/audit-writer.service';

type PublishConfigRepositories = {
  dashboardPublishRepository: Repository<DashboardPublishEntity>;
  dashboardScopeRuleRepository: Repository<DashboardScopeRuleEntity>;
  dashboardAccessRuleRepository: Repository<DashboardAccessRuleEntity>;
};

type PublishDashboardRepositories = {
  dashboardRepository: Repository<DashboardEntity>;
  dashboardPublishRepository: Repository<DashboardPublishEntity>;
  dashboardScopeRuleRepository: Repository<DashboardScopeRuleEntity>;
  dashboardAccessRuleRepository: Repository<DashboardAccessRuleEntity>;
  publishLogRepository: Repository<DashboardPublishLogEntity>;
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
    @Optional()
    private readonly dashboardPublishBundleService?: DashboardPublishBundleService,
    @Optional()
    private readonly dashboardRevisionService?: DashboardRevisionService,
    @Optional()
    private readonly auditWriterService?: AuditWriterService,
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

  async listDashboardPublishSummaries(query: Record<string, unknown> = {}) {
    const pageNo = this.positiveInt(query.pageNo, 1);
    const pageSize = this.positiveInt(query.pageSize, 20);
    const keyword = String(query.keyword ?? '').trim().toLowerCase();
    const dashboards = await this.dashboardRepository.find({ order: { createdAt: 'DESC' } } as never);
    const filteredDashboards = keyword
      ? dashboards.filter((dashboard) =>
          [
            dashboard.dashboardName,
            dashboard.dashboardCode,
            dashboard.description,
          ].some((value) => String(value ?? '').toLowerCase().includes(keyword)))
      : dashboards;
    const total = filteredDashboards.length;
    const pageDashboards = filteredDashboards.slice((pageNo - 1) * pageSize, pageNo * pageSize);
    const dashboardIds = pageDashboards.map((dashboard) => dashboard.id);
    const [publishes, scopeRules, accessRules] = dashboardIds.length
      ? await Promise.all([
          this.dashboardPublishRepository.find({ where: { dashboardId: In(dashboardIds) } } as never),
          this.dashboardScopeRuleRepository.find({
            where: { dashboardId: In(dashboardIds), status: CommonStatus.ACTIVE },
          } as never),
          this.dashboardAccessRuleRepository.find({
            where: { dashboardId: In(dashboardIds), status: CommonStatus.ACTIVE },
          } as never),
        ])
      : [[], [], []];
    const publishMap = new Map(publishes.map((publish) => [publish.dashboardId, publish]));
    const catalogIds = this.uniqueStringIds(publishes.map((publish) => publish.catalogId));
    const categoryIds = this.uniqueStringIds(publishes.map((publish) => publish.categoryId));
    const [catalogs, categories] = await Promise.all([
      catalogIds.length
        ? this.catalogRepository.find({ where: { id: In(catalogIds) } } as never)
        : [],
      categoryIds.length
        ? this.categoryRepository.find({ where: { id: In(categoryIds) } } as never)
        : [],
    ]);
    const catalogNameMap = new Map<string, string>(
      catalogs.map((catalog) => [String(catalog.id), String(catalog.catalogName)] as const),
    );
    const categoryNameMap = new Map<string, string>(
      categories.map((category) => [String(category.id), String(category.categoryName)] as const),
    );
    const ruleMap = new Map<string, Array<{ subjectType: string; subjectId: string }>>();
    for (const rule of [...scopeRules, ...accessRules]) {
      const list = ruleMap.get(rule.dashboardId) ?? [];
      list.push(rule);
      ruleMap.set(rule.dashboardId, list);
    }

    return {
      list: pageDashboards.map((dashboard) =>
        this.buildDashboardPublishSummary(
          dashboard,
          publishMap.get(dashboard.id),
          ruleMap.get(dashboard.id) ?? [],
          catalogNameMap,
          categoryNameMap,
        ),
      ),
      total,
      pageNo,
      pageSize,
    };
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
    if (!this.dataSource) throw new InternalServerErrorException('DataSource unavailable');
    if (!this.dashboardRevisionService) {
      throw new InternalServerErrorException('DashboardRevisionService unavailable');
    }
    const dashboard = await this.ensureDashboard(dashboardId);

    await this.dataSource.transaction(async (manager) => {
      await this.persistPublishConfig(
        dashboardId,
        payload,
        dashboard,
        {
          dashboardPublishRepository: manager.getRepository(DashboardPublishEntity),
          dashboardScopeRuleRepository: manager.getRepository(DashboardScopeRuleEntity),
          dashboardAccessRuleRepository: manager.getRepository(DashboardAccessRuleEntity),
        },
      );
      await this.dashboardRevisionService!.commitPermissionRevision(
        { dashboardIds: [dashboardId] },
        manager,
      );
    });

    await this.writePublishAudit(this.publishLogRepository, {
      dashboardId,
      dashboardName: dashboard.dashboardName,
      operatorUserId,
      actionType: 'config_update',
      actionName: '更新发布配置',
      beforeSnapshot: {},
      afterSnapshot: {
        allowExport: payload.allowExport,
        inheritDataRule: payload.inheritDataRule,
        allowCrossDept: payload.allowCrossDept,
        roleIds: payload.roleIds ?? [],
        deptIds: payload.deptIds ?? [],
        userIds: payload.userIds ?? [],
      },
    });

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
    if (entity.publishStatus === DashboardStatus.PUBLISHED && !this.hasPayloadAudience(payload)) {
      throw new BadRequestException('至少配置一个访问受众，否则门户不可见');
    }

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

  async publishDashboard(
    dashboardId: string,
    operatorUserId: string,
    expectedConfigRevision: string,
  ) {
    if (!this.dataSource) throw new InternalServerErrorException('DataSource unavailable');
    if (!this.dashboardPublishBundleService) {
      throw new InternalServerErrorException('DashboardPublishBundleService unavailable');
    }
    const dashboard = await this.ensureDashboard(dashboardId);
    const candidate = await this.dashboardPublishBundleService.buildCandidate(
      dashboardId,
      expectedConfigRevision,
    );

    return this.dataSource.transaction(async (manager) => {
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        [`dashboard-publish:${dashboardId}`],
      );
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        [`dashboard-config:${dashboardId}`],
      );
      return this.publishDashboardCandidate(
        dashboard,
        candidate,
        operatorUserId,
        {
          dashboardRepository: manager.getRepository(DashboardEntity),
          dashboardPublishRepository: manager.getRepository(DashboardPublishEntity),
          dashboardScopeRuleRepository: manager.getRepository(DashboardScopeRuleEntity),
          dashboardAccessRuleRepository: manager.getRepository(DashboardAccessRuleEntity),
          publishLogRepository: manager.getRepository(DashboardPublishLogEntity),
        },
        manager,
      );
    });
  }

  private async publishDashboardCandidate(
    dashboard: DashboardEntity,
    candidate: DashboardPublishCandidate,
    operatorUserId: string,
    repositories: PublishDashboardRepositories,
    manager: EntityManager,
  ) {
    const dashboardId = dashboard.id;
    const publish =
      (await repositories.dashboardPublishRepository.findOne({
        where: { dashboardId },
        lock: { mode: 'pessimistic_write' },
      } as never)) ??
      repositories.dashboardPublishRepository.create({
        dashboardId,
      });

    await this.ensureActivePublishAudience(dashboardId, repositories);
    await this.dashboardPublishBundleService!.assertCandidateStillCurrent(candidate, manager);
    const publishRevision = this.nextPublishRevision(publish.activePublishRevision);
    const publishedAt = new Date();
    await this.dashboardPublishBundleService!.insertBundle(manager, candidate, publishRevision, publishedAt);

    publish.publishStatus = DashboardStatus.PUBLISHED;
    publish.publishedAt = publishedAt;
    publish.activePublishRevision = publishRevision;
    await repositories.dashboardPublishRepository.save(publish);

    dashboard.status = DashboardStatus.PUBLISHED;
    await repositories.dashboardRepository.save(dashboard);

    await this.writePublishAudit(repositories.publishLogRepository, {
      dashboardId,
      dashboardName: dashboard.dashboardName,
      operatorUserId,
      actionType: 'publish',
      actionName: '发布看板',
      beforeSnapshot: {},
      afterSnapshot: {
        status: DashboardStatus.PUBLISHED,
        publishedAt,
        publishRevision,
      },
    });

    return {
      dashboardId,
      status: DashboardStatus.PUBLISHED,
      publishedAt,
      publishRevision,
    };
  }

  private async ensureActivePublishAudience(
    dashboardId: string,
    repositories: Pick<PublishDashboardRepositories, 'dashboardScopeRuleRepository' | 'dashboardAccessRuleRepository'>,
  ) {
    const [scopeRules, accessRules] = await Promise.all([
      repositories.dashboardScopeRuleRepository.find({
        where: { dashboardId, status: CommonStatus.ACTIVE },
      }),
      repositories.dashboardAccessRuleRepository.find({
        where: { dashboardId, status: CommonStatus.ACTIVE },
      }),
    ]);
    const hasAudience = [...scopeRules, ...accessRules].some((rule) =>
      ['role', 'dept', 'department', 'user'].includes(String(rule.subjectType || '').trim()) &&
      Boolean(String(rule.subjectId || '').trim()),
    );
    if (!hasAudience) {
      throw new BadRequestException('至少配置一个访问受众，否则门户不可见');
    }
  }

  private nextPublishRevision(activePublishRevision: string | null | undefined): string {
    const normalized = String(activePublishRevision ?? '').trim();
    const current = /^\d+$/.test(normalized) ? BigInt(normalized) : 0n;
    return (current + 1n).toString();
  }

  async offlineDashboard(dashboardId: string, operatorUserId: string = 'system') {
    if (!this.dataSource) throw new InternalServerErrorException('DataSource unavailable');
    return this.dataSource.transaction(async (manager) => {
      const dashboardRepository = manager.getRepository(DashboardEntity);
      const dashboardPublishRepository = manager.getRepository(DashboardPublishEntity);
      const publishLogRepository = manager.getRepository(DashboardPublishLogEntity);
      const dashboard = await dashboardRepository.findOne({ where: { id: dashboardId } });
      if (!dashboard) throw new NotFoundException('看板不存在');
    const publish =
      (await dashboardPublishRepository.findOne({ where: { dashboardId } })) ??
      dashboardPublishRepository.create({
        dashboardId,
      });

    publish.publishStatus = DashboardStatus.OFFLINE;
    await dashboardPublishRepository.save(publish);

    dashboard.status = DashboardStatus.OFFLINE;
    await dashboardRepository.save(dashboard);

    await this.writePublishAudit(publishLogRepository, {
      dashboardId,
      dashboardName: dashboard.dashboardName,
      operatorUserId,
      actionType: 'offline',
      actionName: '下线看板',
      beforeSnapshot: { status: DashboardStatus.PUBLISHED },
      afterSnapshot: { status: DashboardStatus.OFFLINE },
    });

    return {
      dashboardId,
      status: DashboardStatus.OFFLINE,
    };
    });
  }

  private buildDashboardPublishSummary(
    dashboard: DashboardEntity,
    publish: DashboardPublishEntity | undefined,
    rules: Array<{ subjectType: string; subjectId: string }>,
    catalogNameMap: Map<string, string>,
    categoryNameMap: Map<string, string>,
  ): DashboardPublishSummary {
    const mergedRules = this.mergeSubjectRules(rules);
    const publishRevision = publish?.activePublishRevision ? String(publish.activePublishRevision) : null;
    const publishStatus = this.canonicalPublishStatus(publish?.publishStatus ?? DashboardStatus.DRAFT);
    const dataBindingStatus = publishRevision ? 'ready' : 'missing';
    const catalogSummary = this.buildTaxonomySummary(
      publish?.catalogId,
      catalogNameMap,
      '目录',
      '未配置目录',
    );
    const categorySummary = this.buildTaxonomySummary(
      publish?.categoryId,
      categoryNameMap,
      '分类',
      '未配置分类',
    );
    const blockingIssues = [
      ...(!catalogSummary.configured ? [{
        code: 'CATALOG_MISSING',
        message: catalogSummary.id ? '发布目录不可用，请重新选择' : '尚未选择发布目录',
      }] : []),
      ...(!categorySummary.configured ? [{
        code: 'CATEGORY_MISSING',
        message: categorySummary.id ? '发布分类不可用，请重新选择' : '尚未选择发布分类',
      }] : []),
      ...(!this.hasMergedAudience(mergedRules) ? [{
        code: 'AUDIENCE_MISSING',
        message: '至少配置一个访问受众，否则门户不可见',
      }] : []),
      ...(dataBindingStatus === 'ready' ? [] : [{
        code: 'PUBLISH_REVISION_MISSING',
        message: '尚未生成可访问的发布版本',
      }]),
    ];
    return {
      dashboardId: dashboard.id,
      dashboardName: dashboard.dashboardName,
      publishStatus,
      publishRevision,
      dataBindingStatus,
      catalogSummary,
      categorySummary,
      audienceSummary: {
        roleCount: mergedRules.filter((rule) => rule.subjectType === 'role').length,
        departmentCount: mergedRules.filter((rule) => rule.subjectType === 'dept').length,
        userCount: mergedRules.filter((rule) => rule.subjectType === 'user').length,
      },
      allowExport: Boolean(publish?.allowExport ?? dashboard.allowExport),
      inheritDataRule: publish?.inheritDataRule !== false,
      publishedAt: this.isoDate(publish?.publishedAt),
      blockingIssues,
      updatedAt: this.isoDate(publish?.updatedAt ?? dashboard.updatedAt) ?? '',
    };
  }

  private canonicalPublishStatus(value: DashboardStatus | string): DashboardPublishSummary['publishStatus'] {
    if (value === DashboardStatus.PENDING) return 'pending';
    if (value === DashboardStatus.PUBLISHED) return 'published';
    if (value === DashboardStatus.OFFLINE) return 'offline';
    return 'draft';
  }

  private async writePublishAudit(
    repository: Repository<DashboardPublishLogEntity>,
    payload: {
      dashboardId: string;
      dashboardName?: string | null;
      operatorUserId?: string;
      actionType: string;
      actionName: string;
      beforeSnapshot: Record<string, unknown>;
      afterSnapshot: Record<string, unknown>;
      resultStatus?: string;
      failureReason?: string | null;
    },
  ) {
    const operatorUserId = this.normalizeOperatorUserId(payload.operatorUserId);
    if (this.auditWriterService) {
      await this.auditWriterService.writePublish({
        operator: { id: operatorUserId, name: operatorUserId },
        action: { code: payload.actionType, name: payload.actionName },
        target: { type: 'dashboard', id: payload.dashboardId, name: payload.dashboardName ?? payload.dashboardId },
        before: payload.beforeSnapshot,
        after: payload.afterSnapshot,
        result: payload.resultStatus ?? 'success',
        failureReason: payload.failureReason,
      });
      return;
    }
    await repository.save(
      repository.create({
        dashboardId: payload.dashboardId,
        operatorUserId,
        operatorUserName: operatorUserId,
        actionType: payload.actionType,
        actionName: payload.actionName,
        targetName: payload.dashboardName ?? payload.dashboardId,
        beforeSnapshot: payload.beforeSnapshot,
        afterSnapshot: payload.afterSnapshot,
        resultStatus: payload.resultStatus ?? 'success',
        failureReason: payload.failureReason ?? null,
      }),
    );
  }

  private isoDate(value: unknown): string | null {
    if (!value) return null;
    if (value instanceof Date) return value.toISOString();
    return String(value);
  }

  private buildTaxonomySummary(
    value: unknown,
    nameMap: Map<string, string>,
    label: string,
    emptyName: string,
  ) {
    const id = this.normalizeBigintId(value == null ? null : String(value));
    if (!id) return { id: null, name: emptyName, configured: false };
    const name = nameMap.get(id);
    return {
      id,
      name: name ?? `${label}已失效`,
      configured: Boolean(name),
    };
  }

  private uniqueStringIds(values: unknown[]) {
    return [...new Set(
      values
        .map((value) => this.normalizeBigintId(value == null ? null : String(value)))
        .filter((value): value is string => Boolean(value)),
    )];
  }

  private positiveInt(value: unknown, fallback: number): number {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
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

  private hasPayloadAudience(payload: SavePublishConfigDto) {
    return [
      ...(payload.roleIds ?? []),
      ...(payload.deptIds ?? []),
      ...(payload.userIds ?? []),
    ].some((id) => Boolean(String(id || '').trim()));
  }

  private hasMergedAudience(rules: Array<{ subjectType: string; subjectId: string }>) {
    return rules.some((rule) =>
      ['role', 'dept', 'department', 'user'].includes(String(rule.subjectType || '').trim()) &&
      Boolean(String(rule.subjectId || '').trim()),
    );
  }
}
