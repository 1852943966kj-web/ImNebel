import { BadRequestException, ForbiddenException, Injectable, InternalServerErrorException, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DASHBOARD_PRESENTATION_POLICY,
  DASHBOARD_PRESENTATION_POLICY_VERSION,
  isDashboardThemeRuntimeSnapshot,
  normalizeDashboardCanvasStyleForLayout,
  resolveDashboardThemeSnapshot,
  stableFingerprint,
} from '@sanqingqi/schemas';
import type { DashboardPublishBundle } from '@sanqingqi/schemas';
import { In, Repository } from 'typeorm';
import {
  DashboardAccessRuleEntity,
  CategoryEntity,
  CommonStatus,
  DashboardEntity,
  DashboardFavoriteEntity,
  DashboardPublishBundleEntity,
  DashboardPublishEntity,
  DashboardRecentEntity,
  DashboardScopeRuleEntity,
  DashboardStatus,
  DashboardVersionEntity,
  DepartmentEntity,
  RoleEntity,
  UserEntity,
  UserRoleRelEntity,
} from '../../database';
import { DashboardService } from '../dashboard/dashboard.service';
import { DashboardRevisionService } from '../dashboard-revision/dashboard-revision.service';
import { evaluateDashboardPublishAccess } from '../publish/publish-access.helper';

@Injectable()
export class PortalService {
  constructor(
    @InjectRepository(DashboardEntity)
    private readonly dashboardRepository: Repository<DashboardEntity>,
    @InjectRepository(DashboardPublishEntity)
    private readonly dashboardPublishRepository: Repository<DashboardPublishEntity>,
    @InjectRepository(DashboardScopeRuleEntity)
    private readonly dashboardScopeRuleRepository: Repository<DashboardScopeRuleEntity>,
    @InjectRepository(DashboardAccessRuleEntity)
    private readonly dashboardAccessRuleRepository: Repository<DashboardAccessRuleEntity>,
    @InjectRepository(DashboardVersionEntity)
    private readonly dashboardVersionRepository: Repository<DashboardVersionEntity>,
    @InjectRepository(DashboardFavoriteEntity)
    private readonly dashboardFavoriteRepository: Repository<DashboardFavoriteEntity>,
    @InjectRepository(DashboardRecentEntity)
    private readonly dashboardRecentRepository: Repository<DashboardRecentEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepository: Repository<RoleEntity>,
    @InjectRepository(UserRoleRelEntity)
    private readonly userRoleRelRepository: Repository<UserRoleRelEntity>,
    @InjectRepository(DepartmentEntity)
    private readonly departmentRepository: Repository<DepartmentEntity>,
    @InjectRepository(CategoryEntity)
    private readonly categoryRepository: Repository<CategoryEntity>,
    private readonly dashboardService: DashboardService,
    @Optional()
    @InjectRepository(DashboardPublishBundleEntity)
    private readonly dashboardPublishBundleRepository?: Repository<DashboardPublishBundleEntity>,
    @Optional()
    private readonly dashboardRevisionService?: DashboardRevisionService,
  ) {}

  async getPortalDashboards(userId?: string) {
    const currentUser = await this.resolveCurrentUser(userId);
    const visibleDashboardIds = await this.getVisibleDashboardIds(currentUser.id);

    const dashboards = visibleDashboardIds.length
      ? await this.dashboardRepository.find({
          where: { id: In(visibleDashboardIds) },
          order: { createdAt: 'DESC' },
        })
      : [];
    const publishes = visibleDashboardIds.length
      ? await this.dashboardPublishRepository.find({
          where: { dashboardId: In(visibleDashboardIds) },
        })
      : [];
    const categoryMap = await this.getCategoryNameMap(publishes.map((item) => item.categoryId));
    const favorites = await this.dashboardFavoriteRepository.find({
      where: { userId: currentUser.id },
    });

    const publishMap = new Map(publishes.map((item) => [item.dashboardId, item]));
    const favoriteSet = new Set(favorites.map((item) => item.dashboardId));

    return {
      list: dashboards.map((dashboard) => {
        const publish = publishMap.get(dashboard.id);
        return {
          dashboardId: dashboard.id,
          dashboardName: dashboard.dashboardName,
          dashboardCode: dashboard.dashboardCode,
          description: dashboard.description,
          categoryName: this.resolveCategoryName(publish?.categoryId, categoryMap),
          isFavorite: favoriteSet.has(dashboard.id),
          updatedAt: dashboard.updatedAt,
          publishStatus: publish?.publishStatus ?? dashboard.status,
          isHomeRecommend: publish?.isHomeRecommend ?? false,
        };
      }),
      total: dashboards.length,
      pageNo: 1,
      pageSize: dashboards.length || 20,
    };
  }

  async getPortalDashboardDetail(id: string, userId?: string) {
    const currentUser = await this.resolveCurrentUser(userId);
    await this.ensureDashboardVisible(id, currentUser.id);

    const dashboard = await this.dashboardRepository.findOne({ where: { id } });
    if (!dashboard) throw new NotFoundException('看板不存在');

    const publish = await this.dashboardPublishRepository.findOne({ where: { dashboardId: id } });
    const categoryMap = await this.getCategoryNameMap([publish?.categoryId]);
    const favorite = await this.dashboardFavoriteRepository.findOne({
      where: { userId: currentUser.id, dashboardId: id },
    });
    const bundle = await this.loadPortalPublishBundle(id);
    const publishedConfig = this.dashboardConfigFromBundle(bundle);
    const liveRevision = await this.livePortalRevision(bundle);

    return {
      dashboardName: dashboard.dashboardName,
      dashboardCode: dashboard.dashboardCode,
      description: dashboard.description,
      categoryName: this.resolveCategoryName(publish?.categoryId, categoryMap),
      isFavorite: Boolean(favorite),
      updatedAt: dashboard.updatedAt,
      ...liveRevision.identity,
      dataUpdatedAt: this.portalDataUpdatedAt(liveRevision.identity, bundle),
      themeSnapshot: this.portalThemeSnapshot(bundle),
      themeFingerprint: bundle.themeFingerprint,
      presentationPolicySnapshot: bundle.presentationPolicySnapshot,
      dashboardSnapshot: bundle.dashboardSnapshot,
      resolvedDefinitions: bundle.resolvedDefinitions,
      canvasStyle: publishedConfig.canvasStyle ?? null,
      pages: publishedConfig.pages ?? [
        { id: 'page_1', name: '页面1', order: 1 },
      ],
      currentPageId: publishedConfig.currentPageId ?? 'page_1',
      filters: publishedConfig.filters ?? [],
      components: publishedConfig.components ?? [],
      allowExport: publish?.allowExport ?? dashboard.allowExport,
    };
  }

  async getPortalDashboardData(
    id: string,
    userId?: string,
    payload?: Record<string, unknown>,
  ) {
    const currentUser = await this.resolveCurrentUser(userId);
    await this.ensureDashboardVisible(id, currentUser.id);

    const publishRevision = this.requirePublishRevision(payload?.publishRevision);
    const bundle = await this.loadPortalPublishBundle(id, publishRevision);
    const publishedConfig = this.dashboardConfigFromBundle(bundle);
    const liveRevision = await this.livePortalRevision(bundle, this.portalComponentIds(payload?.componentIds));

    const preview = await this.getDashboardService().previewDashboardBundle(id, bundle, {
      ...this.sanitizePortalPreviewPayload(payload),
      publishRevision,
      userId: currentUser.id,
      accessContext: 'portal',
      dataRuleMode: await this.resolveDashboardDataRuleMode(id),
    } as any, liveRevision.context);

    const filters = preview?.filters ?? payload?.filters ?? {};
    const dataUpdatedAt = this.portalDataUpdatedAt(liveRevision.identity, bundle);

    return {
      ...liveRevision.identity,
      dataUpdatedAt,
      themeSnapshot: this.portalThemeSnapshot(bundle),
      themeFingerprint: bundle.themeFingerprint,
      presentationPolicySnapshot: bundle.presentationPolicySnapshot,
      filters,
      canvasStyle: publishedConfig.canvasStyle ?? null,
      pages: publishedConfig.pages ?? [
        { id: 'page_1', name: '页面1', order: 1 },
      ],
      currentPageId: publishedConfig.currentPageId ?? 'page_1',
      rowRuleHint:
        currentUser.adminLevel === 'user'
          ? '仅展示当前用户权限范围内的数据'
          : '',
      components: this.attachPortalComponentDetailMetadata(
        preview?.components ?? [],
        publishedConfig.components ?? [],
        filters,
        dataUpdatedAt,
      ),
    };
  }

  async getPortalDashboardFilterOptions(
    id: string,
    filterId: string,
    userId?: string,
    payload?: Record<string, unknown>,
  ) {
    const currentUser = await this.resolveCurrentUser(userId);
    await this.ensureDashboardVisible(id, currentUser.id);

    const publishRevision = this.requirePublishRevision(payload?.publishRevision);
    const bundle = await this.loadPortalPublishBundle(id, publishRevision);
    return this.getDashboardService().getDashboardFilterOptionsBundle(id, filterId, bundle, {
      userId: currentUser.id,
      accessContext: 'portal',
    } as any);
  }

  async getPortalDashboardRevisions(id: string, userId?: string, ifNoneMatch?: string) {
    const currentUser = await this.resolveCurrentUser(userId);
    await this.ensureDashboardVisible(id, currentUser.id);
    const bundle = await this.loadPortalPublishBundle(id);
    const { identity: data } = await this.livePortalRevision(bundle);
    const etag = this.portalRevisionEtag(data);
    if (ifNoneMatch && ifNoneMatch === etag) {
      return { status: 304 as const, etag, data: null };
    }
    return { status: 200 as const, etag, data };
  }

  async toggleFavorite(id: string, userId?: string) {
    const currentUser = await this.resolveCurrentUser(userId);
    await this.ensureDashboardVisible(id, currentUser.id);

    const exists = await this.dashboardFavoriteRepository.findOne({
      where: { userId: currentUser.id, dashboardId: id },
    });

    if (exists) {
      await this.dashboardFavoriteRepository.delete({ id: exists.id });
      return { dashboardId: id, isFavorite: false };
    }

    const entity = this.dashboardFavoriteRepository.create({
      userId: currentUser.id,
      dashboardId: id,
    });
    await this.dashboardFavoriteRepository.save(entity);
    return { dashboardId: id, isFavorite: true };
  }

  async getFavorites(userId?: string) {
    const currentUser = await this.resolveCurrentUser(userId);
    const favorites = await this.dashboardFavoriteRepository.find({
      where: { userId: currentUser.id },
      order: { createdAt: 'DESC' },
    });
    const dashboardIds = favorites.map((item) => item.dashboardId);

    if (!dashboardIds.length) return [];
    const visibleIds = new Set(await this.getVisibleDashboardIds(currentUser.id));

    const dashboards = await this.dashboardRepository.find({
      where: { id: In(dashboardIds) },
    });
    const dashboardMap = new Map(dashboards.map((item) => [item.id, item]));

    return favorites
      .map((item) => {
        const dashboard = dashboardMap.get(item.dashboardId);
        if (!dashboard || !visibleIds.has(dashboard.id)) return null;
        return {
          dashboardId: dashboard.id,
          dashboardName: dashboard.dashboardName,
          dashboardCode: dashboard.dashboardCode,
          createdAt: item.createdAt,
        };
      })
      .filter(Boolean);
  }

  async saveRecentView(id: string, userId?: string, payload?: Record<string, unknown>) {
    const currentUser = await this.resolveCurrentUser(userId);
    await this.ensureDashboardVisible(id, currentUser.id);

    const entity =
      (await this.dashboardRecentRepository.findOne({
        where: { userId: currentUser.id, dashboardId: id },
      })) ??
      this.dashboardRecentRepository.create({
        userId: currentUser.id,
        dashboardId: id,
        lastViewedAt: new Date(),
        lastFilterSnapshot: {},
        viewCount: 0,
      });

    entity.lastViewedAt = new Date();
    entity.lastFilterSnapshot = (payload?.filters as Record<string, unknown>) ?? {};
    entity.viewCount += 1;
    await this.dashboardRecentRepository.save(entity);

    return { success: true };
  }

  async getRecentDashboards(userId?: string) {
    const currentUser = await this.resolveCurrentUser(userId);
    const recents = await this.dashboardRecentRepository.find({
      where: { userId: currentUser.id },
      order: { lastViewedAt: 'DESC' },
    });
    const dashboardIds = recents.map((item) => item.dashboardId);

    if (!dashboardIds.length) return [];
    const visibleIds = new Set(await this.getVisibleDashboardIds(currentUser.id));

    const dashboards = await this.dashboardRepository.find({
      where: { id: In(dashboardIds) },
    });
    const dashboardMap = new Map(dashboards.map((item) => [item.id, item]));

    return recents
      .map((item) => {
        const dashboard = dashboardMap.get(item.dashboardId);
        if (!dashboard || !visibleIds.has(dashboard.id)) return null;
        return {
          dashboardId: dashboard.id,
          dashboardName: dashboard.dashboardName,
          dashboardCode: dashboard.dashboardCode,
          lastViewedAt: item.lastViewedAt,
          viewCount: item.viewCount,
        };
      })
      .filter(Boolean);
  }

  private async ensureDashboardVisible(dashboardId: string, userId: string) {
    const visibleIds = await this.getVisibleDashboardIds(userId);
    if (!visibleIds.includes(dashboardId)) {
      throw new ForbiddenException('当前用户无权查看该看板');
    }
  }

  private async getVisibleDashboardIds(userId: string) {
    const currentUser = await this.resolveCurrentUser(userId);
    const roleIds = await this.resolveRoleIds(currentUser.id);
    const activeDepartment = currentUser.deptId
      ? await this.departmentRepository.findOne({
          where: { id: currentUser.deptId, status: CommonStatus.ACTIVE },
        })
      : null;

    const publishes = await this.dashboardPublishRepository.find({
      where: { publishStatus: DashboardStatus.PUBLISHED },
    });
    const publishIds = publishes.map((item) => item.dashboardId);
    if (!publishIds.length) return [];
    if (this.canVerifyPublishedPortalDashboard(currentUser)) return publishIds;

    const scopeRules = await this.dashboardScopeRuleRepository.find({
      where: { dashboardId: In(publishIds), status: CommonStatus.ACTIVE },
    });
    const accessRules = await this.dashboardAccessRuleRepository.find({
      where: { dashboardId: In(publishIds), status: CommonStatus.ACTIVE },
    });

    const matchedDashboardIds = new Set<string>();
    const publishesByDashboardId = new Map(publishes.map((item) => [item.dashboardId, item]));
    for (const dashboardId of publishIds) {
      const decision = evaluateDashboardPublishAccess({
        publish: publishesByDashboardId.get(dashboardId),
        scopeRules: scopeRules.filter((rule) => rule.dashboardId === dashboardId),
        accessRules: accessRules.filter((rule) => rule.dashboardId === dashboardId),
        user: {
          userId: currentUser.id,
          deptId: activeDepartment?.id ?? null,
          roleIds,
        },
      });
      if (decision.visible) matchedDashboardIds.add(dashboardId);
    }

    return publishIds.filter((item) => matchedDashboardIds.has(item));
  }

  private canVerifyPublishedPortalDashboard(user: UserEntity) {
    return ['super_admin', 'admin'].includes(String(user.adminLevel || '').trim());
  }

  private async resolveCurrentUser(userId?: string) {

    if (userId) {
      const entity = await this.userRepository.findOne({ where: { id: userId } });
      if (entity?.status === CommonStatus.ACTIVE) return entity;
    }
    throw new NotFoundException('用户不存在');
  }

  private async resolveDashboardDataRuleMode(dashboardId: string): Promise<'inherit' | 'skip'> {
    const publish = await this.dashboardPublishRepository.findOne({ where: { dashboardId } });
    return publish?.inheritDataRule === false ? 'skip' : 'inherit';
  }

  private async loadPortalPublishBundle(
    dashboardId: string,
    requestedPublishRevision?: string,
  ): Promise<DashboardPublishBundle> {
    if (!this.dashboardPublishBundleRepository) {
      throw new InternalServerErrorException('发布快照仓库未初始化，已拒绝返回不完整门户数据');
    }
    const publish = await this.dashboardPublishRepository.findOne({ where: { dashboardId } });
    const publishRevision = requestedPublishRevision ?? this.optionalPublishRevision(publish?.activePublishRevision);
    if (!publishRevision) throw new NotFoundException('看板尚未发布快照');
    const entity = await this.dashboardPublishBundleRepository.findOne({
      where: { dashboardId, publishRevision },
    });
    if (!entity) throw new NotFoundException('发布快照不存在');
    return this.normalizePublishBundle(entity.bundleJson);
  }

  private normalizePublishBundle(value: unknown): DashboardPublishBundle {
    const source = value && typeof value === 'object' ? value as DashboardPublishBundle : null;
    if (!source?.dashboardId || !source.publishRevision) {
      throw new NotFoundException('发布快照不可用');
    }
    const policyFields = [
      source.presentationPolicyVersion,
      source.presentationPolicyFingerprint,
      source.presentationPolicySnapshot,
    ];
    const isMissing = (item: unknown) => item === undefined || item === null || item === '';
    const presentCount = policyFields.filter((item) => !isMissing(item)).length;
    if (presentCount === 0) {
      return this.normalizePublishBundleRuntimeShape({
        ...source,
        presentationPolicyVersion: DASHBOARD_PRESENTATION_POLICY_VERSION,
        presentationPolicyFingerprint: stableFingerprint(DASHBOARD_PRESENTATION_POLICY),
        presentationPolicySnapshot: structuredClone(DASHBOARD_PRESENTATION_POLICY),
      });
    }
    if (
      presentCount !== policyFields.length ||
      source.presentationPolicyVersion !== DASHBOARD_PRESENTATION_POLICY_VERSION ||
      !source.presentationPolicySnapshot ||
      typeof source.presentationPolicySnapshot !== 'object' ||
      Array.isArray(source.presentationPolicySnapshot) ||
      source.presentationPolicyFingerprint !== stableFingerprint(source.presentationPolicySnapshot)
    ) {
      throw new InternalServerErrorException('发布快照展示策略不兼容');
    }
    return this.normalizePublishBundleRuntimeShape(source);
  }

  private normalizePublishBundleRuntimeShape(source: DashboardPublishBundle): DashboardPublishBundle {
    if (
      isDashboardThemeRuntimeSnapshot(source.themeSnapshot)
      && source.themeFingerprint !== source.themeSnapshot.fingerprint
    ) {
      throw new InternalServerErrorException('发布快照主题指纹不一致');
    }
    return {
      ...source,
      layoutMode: source.layoutMode === 'business' ? 'business' : this.resolveBundleLayoutMode(source),
      components: this.normalizePublishedComponentSnapshots(source),
      runtimeMappings: this.normalizeRuntimeMappings(source),
    };
  }

  private resolveBundleLayoutMode(source: DashboardPublishBundle): 'commandScreen' | 'business' {
    const canvasStyle = this.objectValue(this.objectValue(source.dashboardSnapshot).canvasStyle);
    return canvasStyle.layoutMode === 'business' ? 'business' : 'commandScreen';
  }

  private normalizePublishedComponentSnapshots(source: DashboardPublishBundle) {
    const indexed = this.objectValue((source as any).components);
    const snapshot = this.objectValue(source.dashboardSnapshot);
    const publishedComponents = Array.isArray(snapshot.components) ? snapshot.components as Array<Record<string, unknown>> : [];
    const result: Record<string, any> = {};
    for (const component of publishedComponents) {
      const componentId = this.componentIdentity(component);
      if (!componentId) continue;
      const viewConfig = this.objectValue(component.viewConfig);
      const existing = this.objectValue(indexed[componentId]);
      const definition = this.objectValue(source.resolvedDefinitions?.[componentId]);
      const queryPlan = this.objectValue(source.queryPlans?.[componentId]);
      result[componentId] = {
        componentId,
        sourceRef: this.clone(existing.sourceRef ?? viewConfig.sourceRef ?? definition.sourceRef),
        sourceRevision: String(existing.sourceRevision ?? viewConfig.sourceRevision ?? definition.sourceRevision ?? ''),
        sourceFingerprint: String(existing.sourceFingerprint ?? viewConfig.sourceFingerprint ?? definition.sourceFingerprint ?? ''),
        analysisTableId: String(existing.analysisTableId ?? viewConfig.analysisTableId ?? definition.analysisTableId ?? ''),
        analysisStepId: String(existing.analysisStepId ?? viewConfig.analysisStepId ?? definition.analysisStepId ?? ''),
        chartSpecSnapshot: this.clone(existing.chartSpecSnapshot ?? viewConfig.chartSpecSnapshot ?? viewConfig.chartSpec ?? definition.chartSpec),
        queryPlanSnapshot: this.clone(existing.queryPlanSnapshot ?? viewConfig.queryPlanSnapshot ?? viewConfig.queryPlan ?? definition.queryPlan),
        frozenQueryPlan: this.clone(existing.frozenQueryPlan ?? queryPlan),
        dashboardOverrides: this.clone(existing.dashboardOverrides ?? viewConfig.dashboardOverrides ?? definition.dashboardOverrides),
        filterBindings: Array.isArray(existing.filterBindings)
          ? this.clone(existing.filterBindings)
          : Array.isArray(viewConfig.dashboardFilterBindings)
            ? this.clone(viewConfig.dashboardFilterBindings)
            : [],
        clickLinkage: this.clone(existing.clickLinkage ?? viewConfig.clickLinkage),
        drilldown: this.clone(existing.drilldown ?? viewConfig.drilldown),
        dataRevision: String(existing.dataRevision ?? source.dataRevision ?? ''),
        permissionRevision: String(existing.permissionRevision ?? source.permissionRevision ?? ''),
      };
    }
    for (const [componentId, componentSnapshot] of Object.entries(indexed)) {
      if (!componentId || result[componentId]) continue;
      result[componentId] = this.clone(componentSnapshot);
    }
    return result;
  }

  private normalizeRuntimeMappings(source: DashboardPublishBundle) {
    const runtimeMappings = this.objectValue((source as any).runtimeMappings);
    const snapshot = this.objectValue(source.dashboardSnapshot);
    return {
      filters: Array.isArray(runtimeMappings.filters)
        ? this.clone(runtimeMappings.filters)
        : Array.isArray(snapshot.filters)
          ? this.clone(snapshot.filters)
          : [],
      interactions: Array.isArray(runtimeMappings.interactions)
        ? this.clone(runtimeMappings.interactions)
        : Array.isArray(snapshot.interactions)
          ? this.clone(snapshot.interactions)
          : [],
      drilldowns: Array.isArray(runtimeMappings.drilldowns)
        ? this.clone(runtimeMappings.drilldowns)
        : Array.isArray(snapshot.drilldowns)
          ? this.clone(snapshot.drilldowns)
          : [],
      fieldMappings: Array.isArray(runtimeMappings.fieldMappings) ? this.clone(runtimeMappings.fieldMappings) : [],
    };
  }

  private async livePortalRevision(bundle: DashboardPublishBundle, componentIds?: string[]) {
    if (!this.dashboardRevisionService) {
      throw new InternalServerErrorException('看板修订服务未初始化，已拒绝返回过期门户数据');
    }
    const context = await this.dashboardRevisionService.getRevisionContext(
      bundle.dashboardId,
      componentIds,
      { surface: 'portal', publishRevision: bundle.publishRevision },
    );
    return {
      context,
      identity: {
        dashboardId: bundle.dashboardId,
        publishRevision: bundle.publishRevision,
          dashboardConfigRevision: bundle.dashboardConfigRevision,
          dataRevision: context.dataRevision,
          ...(context.dataUpdatedAt ? { dataUpdatedAt: context.dataUpdatedAt } : {}),
          permissionRevision: context.permissionRevision,
        presentationPolicyVersion: bundle.presentationPolicyVersion,
        presentationPolicyFingerprint: bundle.presentationPolicyFingerprint,
      },
    };
  }

  private portalComponentIds(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const componentIds = [...new Set(value.map((item) => String(item ?? '').trim()).filter(Boolean))];
    return componentIds.length ? componentIds : undefined;
  }

  private requirePublishRevision(value: unknown): string {
    const revision = this.optionalPublishRevision(value);
    if (!revision) throw new BadRequestException('缺少 publishRevision');
    return revision;
  }

  private optionalPublishRevision(value: unknown): string | undefined {
    const revision = String(value ?? '').trim();
    return /^\d+$/.test(revision) ? revision : undefined;
  }

  private dashboardConfigFromBundle(bundle: DashboardPublishBundle) {
    const snapshot = (bundle.dashboardSnapshot ?? {}) as Record<string, unknown>;
    const components = Array.isArray(snapshot.components) ? snapshot.components : [];
    const normalizedCanvasStyle = normalizeDashboardCanvasStyleForLayout({
      ...(snapshot.canvasStyle && typeof snapshot.canvasStyle === 'object' ? snapshot.canvasStyle as Record<string, unknown> : {}),
      layoutMode: bundle.layoutMode,
    });
    const publishedTheme = isDashboardThemeRuntimeSnapshot(bundle.themeSnapshot)
      ? bundle.themeSnapshot
      : null;
    const canvasStyle = publishedTheme
      ? {
          ...normalizedCanvasStyle,
          layoutMode: publishedTheme.layoutMode,
          themeId: publishedTheme.id,
          themeVersion: publishedTheme.version,
          backgroundColor: publishedTheme.canvas.backgroundColor,
          backgroundImage: publishedTheme.canvas.backgroundImage,
          backgroundFit: publishedTheme.canvas.backgroundFit,
          backgroundPosition: publishedTheme.canvas.backgroundPosition,
          backgroundOverlay: publishedTheme.canvas.backgroundOverlay,
        }
      : normalizedCanvasStyle;
    return {
      ...snapshot,
      canvasStyle,
      pages: Array.isArray(snapshot.pages) ? snapshot.pages : [{ id: 'page_1', name: '页面1', order: 1 }],
      currentPageId: typeof snapshot.currentPageId === 'string' ? snapshot.currentPageId : 'page_1',
      filters: Array.isArray(snapshot.filters) ? snapshot.filters : [],
      components: components.map((component) => {
        const next = structuredClone(component) as Record<string, unknown>;
        const componentId = this.componentIdentity(next);
        const runtimeSnapshot = componentId ? bundle.components?.[componentId] : undefined;
        const definition = componentId ? bundle.resolvedDefinitions?.[componentId] : undefined;
        if (runtimeSnapshot) {
          const baseViewConfig = definition
            ? {
                ...(next.viewConfig && typeof next.viewConfig === 'object' ? next.viewConfig as Record<string, unknown> : {}),
                ...structuredClone(definition),
              }
            : next.viewConfig;
          next.viewConfig = this.applyPublishedComponentSnapshot(baseViewConfig, runtimeSnapshot);
        } else if (definition) {
          next.viewConfig = {
            ...(next.viewConfig && typeof next.viewConfig === 'object' ? next.viewConfig as Record<string, unknown> : {}),
            ...structuredClone(definition),
          };
        }
        return next;
      }),
    };
  }

  private portalThemeSnapshot(bundle: DashboardPublishBundle) {
    if (isDashboardThemeRuntimeSnapshot(bundle.themeSnapshot)) return bundle.themeSnapshot;
    const snapshot = this.objectValue(bundle.themeSnapshot);
    const canvasStyle = normalizeDashboardCanvasStyleForLayout({
      ...this.objectValue(this.objectValue(bundle.dashboardSnapshot).canvasStyle),
      layoutMode: bundle.layoutMode,
    });
    const layoutThemeId = canvasStyle.layoutMode === 'business'
      ? 'business-management-light'
      : 'commerce-command-dark';
    const snapshotId = String(snapshot.id || '').trim();
    const legacySnapshotIds = new Set(['', 'clean-light', 'platform-operations-light']);
    if (!snapshotId || legacySnapshotIds.has(snapshotId)) {
      return resolveDashboardThemeSnapshot({ themeId: layoutThemeId });
    }
    return snapshot;
  }

  private applyPublishedComponentSnapshot(viewConfig: unknown, runtimeSnapshot: Record<string, unknown>) {
    const current = this.objectValue(viewConfig);
    const chartSpecSnapshot = runtimeSnapshot.chartSpecSnapshot;
    const queryPlanSnapshot = runtimeSnapshot.queryPlanSnapshot;
    return {
      ...current,
      sourceRef: this.clone(runtimeSnapshot.sourceRef),
      sourceRevision: runtimeSnapshot.sourceRevision,
      sourceFingerprint: runtimeSnapshot.sourceFingerprint,
      analysisTableId: runtimeSnapshot.analysisTableId,
      analysisStepId: runtimeSnapshot.analysisStepId,
      chartSpec: this.clone(chartSpecSnapshot),
      chartSpecSnapshot: this.clone(chartSpecSnapshot),
      queryPlan: this.clone(queryPlanSnapshot),
      queryPlanSnapshot: this.clone(queryPlanSnapshot),
      dashboardOverrides: this.clone(runtimeSnapshot.dashboardOverrides),
      dashboardFilterBindings: this.clone(runtimeSnapshot.filterBindings),
      clickLinkage: this.clone(runtimeSnapshot.clickLinkage ?? current.clickLinkage),
      drilldown: this.clone(runtimeSnapshot.drilldown ?? current.drilldown),
    };
  }

  private componentIdentity(component: Record<string, unknown>): string {
    return String(component.id || component.componentCode || component.componentId || '').trim();
  }

  private portalRevisionEtag(value: { dashboardId: string; publishRevision: string; dataRevision: string; permissionRevision: string }) {
    return `"portal:${value.dashboardId}:${value.publishRevision}:${value.dataRevision}:${value.permissionRevision}"`;
  }

  private portalDataUpdatedAt(
    identity: { dataUpdatedAt?: string },
    bundle: DashboardPublishBundle,
  ) {
    return identity.dataUpdatedAt ?? bundle.createdAt;
  }

  private attachPortalComponentDetailMetadata(
    previewComponents: Array<Record<string, unknown>>,
    publishedComponents: Array<Record<string, unknown>>,
    filters: Record<string, unknown>,
    dataUpdatedAt: string,
  ) {
    const publishedMap = new Map(
      publishedComponents
        .map((component) => [this.componentIdentity(component), component] as const)
        .filter(([componentId]) => componentId),
    );
    return previewComponents.map((component) => {
      const componentId = this.componentIdentity(component);
      const published = publishedMap.get(componentId) ?? {};
      const viewConfig = {
        ...(
          published.viewConfig && typeof published.viewConfig === 'object'
            ? published.viewConfig as Record<string, unknown>
            : {}
        ),
        ...(
          component.viewConfig && typeof component.viewConfig === 'object'
            ? component.viewConfig as Record<string, unknown>
            : {}
        ),
      };
      const rows = Array.isArray(component.rows)
        ? component.rows as Array<Record<string, unknown>>
        : this.rowsFromSeries(component, viewConfig);
      const columns = this.portalDetailColumns(rows, viewConfig);
      return {
        ...component,
        rows,
        columns,
        sourceRef: this.clone(viewConfig.sourceRef),
        sourceFingerprint: String(
          component.sourceFingerprint
          ?? viewConfig.sourceFingerprint
          ?? (viewConfig.sourceRef as any)?.sourceFingerprint
          ?? '',
        ),
        chartSpecSnapshot: this.clone(viewConfig.chartSpecSnapshot),
        queryPlanSnapshot: this.clone(viewConfig.queryPlanSnapshot),
        dashboardOverrides: this.clone(viewConfig.dashboardOverrides),
        fieldDisplayNames: Object.fromEntries(columns.map((column) => [column.key, column.title])),
        filters,
        dataUpdatedAt,
        qualityWarnings: Array.isArray(component.qualityWarnings) ? component.qualityWarnings : [],
      };
    });
  }

  private rowsFromSeries(
    component: Record<string, unknown>,
    viewConfig: Record<string, unknown>,
  ): Array<Record<string, unknown>> {
    const categories = Array.isArray(component.categories) ? component.categories : [];
    const series = Array.isArray(component.series) ? component.series as Array<Record<string, unknown>> : [];
    if (categories.length === 0 && series.length === 0) return [];
    const dimensionField = this.portalFirstField(viewConfig.xField) || '分类';
    const measures = Array.isArray(viewConfig.yFields) ? viewConfig.yFields : [];
    const rowCount = Math.max(
      categories.length,
      ...series.map((item) => Array.isArray(item.data) ? item.data.length : 0),
      0,
    );
    return Array.from({ length: rowCount }, (_, index) => {
      const row: Record<string, unknown> = {};
      if (categories[index] !== undefined) row[dimensionField] = categories[index];
      series.forEach((item, seriesIndex) => {
        const measure = measures[seriesIndex];
        const field = this.portalFieldName(measure) || String(item.name ?? `指标${seriesIndex + 1}`);
        const value = Array.isArray(item.data) ? item.data[index] : undefined;
        if (value !== undefined) row[field] = value;
      });
      return row;
    });
  }

  private portalDetailColumns(
    rows: Array<Record<string, unknown>>,
    viewConfig: Record<string, unknown>,
  ) {
    const configuredFields = [
      ...this.portalFieldList(viewConfig.tableFields),
      ...this.portalFieldList(viewConfig.xField),
      ...this.portalMeasureFields(viewConfig.yFields),
      ...this.portalMeasureFields(viewConfig.metricItems),
    ];
    const rowFields = Object.keys(rows[0] ?? {});
    const fields = [...new Set((configuredFields.length ? configuredFields : rowFields).filter(Boolean))];
    return fields.map((field) => ({
      key: field,
      title: this.portalDisplayName(field, viewConfig),
    }));
  }

  private portalFieldList(value: unknown): string[] {
    if (!Array.isArray(value)) {
      const field = this.portalFirstField(value);
      return field ? [field] : [];
    }
    return value
      .map((item) => this.portalFirstField(item))
      .filter((item): item is string => Boolean(item));
  }

  private portalMeasureFields(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value
      .map((item) => this.portalFieldName(item))
      .filter((item): item is string => Boolean(item));
  }

  private portalFirstField(value: unknown): string {
    if (Array.isArray(value)) return this.portalFirstField(value[0]);
    return this.portalFieldName(value);
  }

  private portalFieldName(value: unknown): string {
    if (typeof value === 'string') return value.trim();
    if (value && typeof value === 'object') return String((value as Record<string, unknown>).field ?? '').trim();
    return '';
  }

  private portalDisplayName(field: string, viewConfig: Record<string, unknown>): string {
    const candidates = [
      ...this.portalDisplayCandidates(viewConfig.xField),
      ...this.portalDisplayCandidates(viewConfig.yFields),
      ...this.portalDisplayCandidates(viewConfig.metricItems),
    ];
    return candidates.find((candidate) => candidate.field === field)?.displayName || field;
  }

  private portalDisplayCandidates(value: unknown): Array<{ field: string; displayName: string }> {
    const items = Array.isArray(value) ? value : [value];
    return items
      .map((item) => {
        if (typeof item === 'string') return { field: item.trim(), displayName: item.trim() };
        if (!item || typeof item !== 'object') return { field: '', displayName: '' };
        const record = item as Record<string, unknown>;
        const field = String(record.field ?? '').trim();
        return {
          field,
          displayName: String(record.displayName ?? field).trim(),
        };
      })
      .filter((item) => item.field);
  }

  private objectValue(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  }

  private clone<T>(value: T): T {
    return value === undefined ? value : structuredClone(value);
  }

  private async resolveRoleIds(userId: string) {
    const roleRels = await this.userRoleRelRepository.find({
      where: { userId },
    });

    if (roleRels.length) {
      const roles = await this.roleRepository.find({
        where: {
          id: In(roleRels.map((item) => item.roleId)),
          status: CommonStatus.ACTIVE,
        },
      });
      return roles.map((role) => role.id);
    }

    return [];
  }

  private async getCategoryNameMap(categoryIds: Array<string | null | undefined>) {
    const ids = [...new Set(categoryIds.filter(Boolean).map((item) => String(item)))];
    if (!ids.length) return new Map<string, string>();

    const categories = await this.categoryRepository.find({
      where: { id: In(ids), status: CommonStatus.ACTIVE },
    });
    return new Map(categories.map((item) => [item.id, item.categoryName]));
  }

  private resolveCategoryName(categoryId: string | null | undefined, categoryMap: Map<string, string>) {
    if (!categoryId) return '未分类';
    return categoryMap.get(categoryId) || '未分类';
  }

  private sanitizePortalPreviewPayload(payload?: Record<string, unknown>) {
    const {
      simulateUserId: _simulateUserId,
      userId: _userId,
      currentUserId: _currentUserId,
      accessContext: _accessContext,
      sourceRevision: _sourceRevision,
      dataRevision: _dataRevision,
      permissionRevision: _permissionRevision,
      userScopeFingerprint: _userScopeFingerprint,
      ...safePayload
    } = payload ?? {};
    return safePayload;
  }

  private getDashboardService() {
    if (!this.dashboardService) {
      throw new InternalServerErrorException('看板数据服务未初始化，已拒绝返回不完整门户数据');
    }
    return this.dashboardService;
  }
}
