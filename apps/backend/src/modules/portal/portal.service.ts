import { ForbiddenException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  DashboardAccessRuleEntity,
  CategoryEntity,
  CommonStatus,
  DashboardEntity,
  DashboardFavoriteEntity,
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
    const version = await this.dashboardVersionRepository.findOne({
      where: { dashboardId: id, isCurrent: true },
    });
    const favorite = await this.dashboardFavoriteRepository.findOne({
      where: { userId: currentUser.id, dashboardId: id },
    });

    return {
      dashboardId: dashboard.id,
      dashboardName: dashboard.dashboardName,
      dashboardCode: dashboard.dashboardCode,
      description: dashboard.description,
      categoryName: this.resolveCategoryName(publish?.categoryId, categoryMap),
      isFavorite: Boolean(favorite),
      updatedAt: dashboard.updatedAt,
      dataUpdatedAt: dashboard.updatedAt,
      canvasStyle: (version?.configJson?.canvasStyle as Record<string, unknown>) ?? null,
      pages: (version?.configJson?.pages as Array<Record<string, unknown>>) ?? [
        { id: 'page_1', name: '页面1', order: 1 },
      ],
      currentPageId: (version?.configJson?.currentPageId as string) ?? 'page_1',
      filters: (version?.configJson?.filters as Array<Record<string, unknown>>) ?? [],
      components: (version?.configJson?.components as Array<Record<string, unknown>>) ?? [],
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

    // 从数据库读取看板当前版本配置
    const version = await this.dashboardVersionRepository.findOne({
      where: { dashboardId: id, isCurrent: true },
    });

    if (!version) {
      return {
        dashboardId: id,
        filters: payload?.filters ?? {},
        rowRuleHint: '看板版本配置不存在',
        components: [],
        tableData: { columns: [], rows: [] },
      };
    }

    const preview = await this.getDashboardService().previewDashboard(id, {
      ...this.sanitizePortalPreviewPayload(payload),
      userId: currentUser.id,
      accessContext: 'portal',
      dataRuleMode: await this.resolveDashboardDataRuleMode(id),
    } as any);

    return {
      dashboardId: id,
      filters: preview.filters ?? payload?.filters ?? {},
      canvasStyle: (version.configJson?.canvasStyle as Record<string, unknown>) ?? null,
      pages: (version.configJson?.pages as Array<Record<string, unknown>>) ?? [
        { id: 'page_1', name: '页面1', order: 1 },
      ],
      currentPageId: (version.configJson?.currentPageId as string) ?? 'page_1',
      rowRuleHint:
        currentUser.adminLevel === 'user'
          ? '仅展示当前用户权限范围内的数据'
          : '',
      components: preview.components ?? [],
      tableData: {
        columns: [],
        rows: [],
      },
    };
  }

  async getPortalDashboardFilterOptions(id: string, filterId: string, userId?: string) {
    const currentUser = await this.resolveCurrentUser(userId);
    await this.ensureDashboardVisible(id, currentUser.id);

    return this.getDashboardService().getDashboardFilterOptions(id, filterId, {
      userId: currentUser.id,
    } as any);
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

    const publishes = await this.dashboardPublishRepository.find({
      where: { publishStatus: DashboardStatus.PUBLISHED },
    });
    const publishIds = publishes.map((item) => item.dashboardId);
    if (!publishIds.length) return [];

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
          deptId: currentUser.deptId,
          roleIds,
        },
      });
      if (decision.visible) matchedDashboardIds.add(dashboardId);
    }

    return publishIds.filter((item) => matchedDashboardIds.has(item));
  }

  private async resolveCurrentUser(userId?: string) {

    if (userId) {
      const entity = await this.userRepository.findOne({ where: { id: userId } });
      if (entity) return entity;
    }
    throw new NotFoundException('用户不存在');
  }

  private async resolveDashboardDataRuleMode(dashboardId: string): Promise<'inherit' | 'skip'> {
    const publish = await this.dashboardPublishRepository.findOne({ where: { dashboardId } });
    return publish?.inheritDataRule === false ? 'skip' : 'inherit';
  }

  private async resolveRoleIds(userId: string) {
    const roleRels = await this.userRoleRelRepository.find({
      where: { userId },
    });

    if (roleRels.length) {
      const roles = await this.roleRepository.find({
        where: { id: In(roleRels.map((item) => item.roleId)) },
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
