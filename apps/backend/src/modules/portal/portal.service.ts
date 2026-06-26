import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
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

@Injectable()
export class PortalService {
  constructor(
    @InjectRepository(DashboardEntity)
    private readonly dashboardRepository: Repository<DashboardEntity>,
    @InjectRepository(DashboardPublishEntity)
    private readonly dashboardPublishRepository: Repository<DashboardPublishEntity>,
    @InjectRepository(DashboardScopeRuleEntity)
    private readonly dashboardScopeRuleRepository: Repository<DashboardScopeRuleEntity>,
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
          categoryName: this.getMockCategoryName(publish?.categoryId),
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
      categoryName: this.getMockCategoryName(publish?.categoryId),
      isFavorite: Boolean(favorite),
      updatedAt: dashboard.updatedAt,
      dataUpdatedAt: dashboard.updatedAt,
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

    const components = (version.configJson?.components ?? []) as Array<
      Record<string, unknown>
    >;

    return {
      dashboardId: id,
      filters: payload?.filters ?? {},
      rowRuleHint:
        currentUser.adminLevel === 'user'
          ? '仅展示当前用户权限范围内的数据'
          : '',
      components: components.map((comp: Record<string, unknown>) => ({
        componentCode: comp.componentCode,
        componentType: comp.componentType,
        chartType: comp.chartType,
        title: comp.title || '图表',
        series: [{ name: '演示数据', data: [120, 132, 150, 145, 168, 155] }],
        categories: ['1月', '2月', '3月', '4月', '5月', '6月'],
      })),
      tableData: {
        columns: [
          { title: '区域', dataIndex: 'region' },
          { title: '销售额', dataIndex: 'sales' },
        ],
        rows: [
          { region: '华东', sales: '586.5万' },
          { region: '华南', sales: '423.8万' },
          { region: '华北', sales: '352.1万' },
        ],
      },
    };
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

    const dashboards = await this.dashboardRepository.find({
      where: { id: In(dashboardIds) },
    });
    const dashboardMap = new Map(dashboards.map((item) => [item.id, item]));

    return favorites
      .map((item) => {
        const dashboard = dashboardMap.get(item.dashboardId);
        if (!dashboard) return null;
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

    const dashboards = await this.dashboardRepository.find({
      where: { id: In(dashboardIds) },
    });
    const dashboardMap = new Map(dashboards.map((item) => [item.id, item]));

    return recents
      .map((item) => {
        const dashboard = dashboardMap.get(item.dashboardId);
        if (!dashboard) return null;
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

    const subjectIds = new Set<string>([currentUser.id]);
    if (currentUser.deptId) subjectIds.add(currentUser.deptId);
    roleIds.forEach((roleId) => subjectIds.add(roleId));

    const publishes = await this.dashboardPublishRepository.find({
      where: { publishStatus: DashboardStatus.PUBLISHED },
    });
    const publishIds = publishes.map((item) => item.dashboardId);
    if (!publishIds.length) return [];

    const scopeRules = await this.dashboardScopeRuleRepository.find({
      where: { dashboardId: In(publishIds) },
    });

    const matchedDashboardIds = new Set<string>();
    for (const rule of scopeRules) {
      if (
        (rule.subjectType === 'user' && subjectIds.has(rule.subjectId)) ||
        (rule.subjectType === 'dept' && subjectIds.has(rule.subjectId)) ||
        (rule.subjectType === 'role' && subjectIds.has(rule.subjectId))
      ) {
        matchedDashboardIds.add(rule.dashboardId);
      }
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

  private getMockCategoryName(categoryId?: string | null) {
    if (categoryId === 'category-expense') return '费用分析';
    return '未分类';
  }
}
