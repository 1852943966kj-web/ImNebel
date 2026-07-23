export type ProductArea = 'analysis' | 'admin' | 'portal';

export type ProductNavigationItem = {
  key: string;
  label: string;
  path?: string;
  icon?: string;
  permission?: string;
  children?: ProductNavigationItem[];
};

export type ProductStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type FocusReturnContext = {
  productArea: Extract<ProductArea, 'analysis' | 'admin'>;
  path: string;
  scrollX: number;
  scrollY: number;
};

export const productAreaDefaultPaths: Record<ProductArea, string> = {
  analysis: '/workspace',
  admin: '/org/departments',
  portal: '/dashboards',
};

export const productAreaOptions: Array<{ value: ProductArea; label: string }> = [
  { value: 'analysis', label: '分析工作' },
  { value: 'admin', label: '管理控制台' },
  { value: 'portal', label: '数据门户' },
];

export const adminNavigationGroups: Record<Extract<ProductArea, 'analysis' | 'admin'>, ProductNavigationItem[]> = {
  analysis: [
    { key: 'Workspace', label: '工作台', path: '/workspace', icon: 'workspace' },
    { key: 'DataCenterHub', label: '数据中心', path: '/data-center', icon: 'data' },
    { key: 'SemanticModels', label: '语义模型', path: '/semantic-models', icon: 'semantic' },
    {
      key: 'analysis-center',
      label: '分析中心',
      icon: 'analysis',
      children: [{ key: 'AnalysisTables', label: '分析表', path: '/analysis/tables' }],
    },
    {
      key: 'dashboard-center',
      label: '看板中心',
      icon: 'dashboard',
      children: [{ key: 'Dashboards', label: '看板', path: '/dashboard-center/dashboards' }],
    },
    {
      key: 'publish-center',
      label: '发布中心',
      icon: 'publish',
      children: [{ key: 'PublishDashboards', label: '看板发布', path: '/publish-center/dashboards' }],
    },
  ],
  admin: [
    {
      key: 'organization',
      label: '组织与账号',
      icon: 'organization',
      children: [
        { key: 'Departments', label: '部门管理', path: '/org/departments' },
        { key: 'OrgUsers', label: '用户管理', path: '/org/users' },
        { key: 'Roles', label: '角色管理', path: '/org/roles' },
        { key: 'UserOwnerRelations', label: '用户归属关系', path: '/org/user-owner-relations' },
        { key: 'AdminLevels', label: '管理员等级', path: '/org/admin-levels' },
      ],
    },
    {
      key: 'permission-center',
      label: '权限中心',
      icon: 'permission',
      children: [
        { key: 'PermissionFunctions', label: '功能权限', path: '/permission/functions' },
        { key: 'DashboardAccess', label: '看板访问权限', path: '/permission/dashboard-access' },
        { key: 'DataRules', label: '行级数据权限', path: '/permission/data-rules' },
        { key: 'FieldRules', label: '字段级权限', path: '/permission/field-rules' },
        { key: 'PermissionPreview', label: '行权限预览', path: '/permission/preview' },
      ],
    },
    { key: 'AuditOverview', label: '审计日志', path: '/audit/overview', icon: 'audit' },
    {
      key: 'system-settings',
      label: '系统设置',
      icon: 'settings',
      children: [
        {
          key: 'AiProviderConfigs',
          label: 'AI API 配置',
          path: '/settings/ai-providers',
          permission: 'ai-provider:manage',
        },
      ],
    },
  ],
};

const routePrefixes: Record<ProductArea, string[]> = {
  analysis: [
    '/workspace',
    '/data-center',
    '/semantic-models',
    '/analysis',
    '/dashboard-center',
    '/publish-center',
    '/ai-html',
    '/forbidden',
  ],
  admin: ['/org', '/permission', '/audit', '/settings'],
  portal: ['/dashboards', '/favorites', '/recent', '/forbidden', '/not-found'],
};

const areaRouteKeyPrefix = 'product-ui:last-route:';
const focusReturnKeyPrefix = 'product-ui:focus-return:';

function routeBelongsToArea(area: ProductArea, path: string): boolean {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return false;
  let pathname = '';
  try {
    const parsed = new URL(path, 'https://product.local');
    if (parsed.origin !== 'https://product.local') return false;
    pathname = parsed.pathname;
  } catch {
    return false;
  }
  return routePrefixes[area].some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function normalizeProductAreaPath(area: ProductArea, path: unknown): string {
  if (typeof path !== 'string') return productAreaDefaultPaths[area];
  const candidate = path.trim();
  return routeBelongsToArea(area, candidate) ? candidate : productAreaDefaultPaths[area];
}

export function navigationToggleLabel(state: {
  isMobile: boolean;
  mobileMenuOpen: boolean;
  collapsed: boolean;
}): string {
  if (state.isMobile) return state.mobileMenuOpen ? '关闭导航' : '展开导航';
  return state.collapsed ? '展开导航' : '收起导航';
}

export function saveProductAreaRoute(storage: ProductStorage, area: ProductArea, path: string): void {
  storage.setItem(`${areaRouteKeyPrefix}${area}`, normalizeProductAreaPath(area, path));
}

export function readProductAreaRoute(storage: ProductStorage, area: ProductArea): string {
  return normalizeProductAreaPath(area, storage.getItem(`${areaRouteKeyPrefix}${area}`));
}

export function storeFocusReturnContext(storage: ProductStorage, context: FocusReturnContext): void {
  const normalized: FocusReturnContext = {
    productArea: context.productArea,
    path: normalizeProductAreaPath(context.productArea, context.path),
    scrollX: Number.isFinite(context.scrollX) ? Math.max(0, context.scrollX) : 0,
    scrollY: Number.isFinite(context.scrollY) ? Math.max(0, context.scrollY) : 0,
  };
  storage.setItem(`${focusReturnKeyPrefix}${context.productArea}`, JSON.stringify(normalized));
}

export function consumeFocusReturnContext(
  storage: ProductStorage,
  area: Extract<ProductArea, 'analysis' | 'admin'>,
  fallbackPath: string,
): FocusReturnContext {
  const key = `${focusReturnKeyPrefix}${area}`;
  const raw = storage.getItem(key);
  storage.removeItem(key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<FocusReturnContext>;
      if (parsed.productArea === area) {
        return {
          productArea: area,
          path: normalizeProductAreaPath(area, parsed.path),
          scrollX: Number.isFinite(parsed.scrollX) ? Math.max(0, Number(parsed.scrollX)) : 0,
          scrollY: Number.isFinite(parsed.scrollY) ? Math.max(0, Number(parsed.scrollY)) : 0,
        };
      }
    } catch {
      storage.removeItem(key);
    }
  }
  return {
    productArea: area,
    path: normalizeProductAreaPath(area, fallbackPath),
    scrollX: 0,
    scrollY: 0,
  };
}
