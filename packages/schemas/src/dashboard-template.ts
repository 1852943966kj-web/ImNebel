import type {
  Aggregation,
  ChartDataResult,
  ChartEncodings,
  ChartType,
  ValueFormat,
} from './chart-runtime.js';

export type DashboardTemplateIndustry = 'ecommerce' | 'company-management' | 'media';
export type DashboardTemplateStyle =
  | 'clear-operations'
  | 'business-management'
  | 'vibrant-commerce'
  | 'immersive-dark';
export type DashboardTemplateForm = 'single-page' | 'multi-page-report' | 'fixed-screen';
export type TemplateFieldType = 'string' | 'number' | 'date' | 'datetime';
export type TemplateFieldRoleKind =
  | 'dimension'
  | 'measure'
  | 'ratio-numerator'
  | 'ratio-denominator'
  | 'filter';

export type TemplateFieldRole = {
  id: string;
  label: string;
  analysisSlotId: string;
  role: TemplateFieldRoleKind;
  expectedTypes: TemplateFieldType[];
  aggregation?: Aggregation;
  required: boolean;
  aliases: string[];
};

export type TemplateMeasureBlueprint =
  | {
      id: string;
      kind: 'value';
      fieldRoleId: string;
      aggregation: Aggregation;
      displayName?: string;
      format?: ValueFormat;
    }
  | {
      id: string;
      kind: 'ratio';
      numeratorRoleId: string;
      denominatorRoleId: string;
      numeratorAggregation: Aggregation;
      denominatorAggregation: Aggregation;
      multiplier: number;
      displayName?: string;
      format: ValueFormat;
    };

export type TemplateChartBlueprint = {
  analysisSlotId: string;
  chartType: ChartType;
  title: string;
  dimensions: Array<{ id: string; fieldRoleId: string; displayName?: string }>;
  measures: TemplateMeasureBlueprint[];
  encodings: ChartEncodings;
  visual: Record<string, unknown>;
  interaction: Record<string, unknown>;
};

export type TemplateComponentBlueprint = {
  id: string;
  pageId: string;
  kind: 'text' | 'filter' | 'chart' | 'metricCard' | 'table';
  label: string;
  position: { x: number; y: number; sizeX: number; sizeY: number };
  requiredRoleIds: string[];
  optional: boolean;
  visual?: Record<string, unknown>;
  text?: { content: string };
  filter?: {
    contextKey: string;
    filterType: 'dateRange' | 'select' | 'input';
    fieldRoleId: string;
    targetComponentIds: string[];
  };
  chart?: TemplateChartBlueprint;
};

export type DashboardTemplateAsset = {
  path: string;
  kind: 'thumbnail' | 'canvas-background' | 'page-header';
  origin: 'original' | 'generated' | 'licensed';
  license: string;
  sha256: string;
};

export type DashboardTemplateDefinition = {
  id: string;
  version: number;
  name: string;
  description: string;
  industry: DashboardTemplateIndustry;
  style: DashboardTemplateStyle;
  form: DashboardTemplateForm;
  themeId: string;
  canvas: {
    width: 1920;
    height: 1080;
    grid: 10;
    backgroundImage?: string;
    backgroundFit?: 'cover' | 'contain' | 'fill';
    backgroundPosition?: string;
    backgroundImageHeight?: number;
    backgroundOverlay?: string;
  };
  pages: Array<{ id: string; name: string; order: number }>;
  analysisSlots: Array<{ id: string; label: string; required: boolean }>;
  fieldRoles: TemplateFieldRole[];
  filterContexts: Array<{
    id: string;
    label: string;
    roleId: string;
    scope: 'global' | 'page';
    pageId?: string;
  }>;
  assets: {
    thumbnail: string;
    pageThumbnails?: Record<string, string>;
    canvasBackground?: string;
    pageHeaderBackground?: string;
    entries: DashboardTemplateAsset[];
  };
  demoFixtureId: string;
  components: TemplateComponentBlueprint[];
  fingerprint: string;
};

export type TemplateMappedField = {
  field: string;
  displayName: string;
  type: TemplateFieldType;
};

export type DashboardTemplateMapping = {
  analysisSlots: Record<
    string,
    { analysisTableId: string; datasetId?: string; inputNodeId?: string }
  >;
  fields: Record<string, TemplateMappedField>;
  confirmedRoleIds: string[];
};

export type DashboardTemplateOrigin = {
  templateId: string;
  templateVersion: number;
  templateFingerprint: string;
  applyMode: 'create' | 'replace';
  fieldMappings: Record<string, { analysisTableId: string; field: string }>;
};

export type DashboardTemplateDemoFixture = {
  id: string;
  componentResults: Record<string, ChartDataResult>;
  filterOptions: Record<string, Array<{ label: string; value: unknown }>>;
};

export type DashboardTemplateDiagnostic = {
  code: string;
  message: string;
  path?: string;
};

export type DashboardTemplateValidationResult = {
  valid: boolean;
  diagnostics: DashboardTemplateDiagnostic[];
};

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(cleanText).filter(Boolean) : [];
}

function addDuplicateIdDiagnostics(
  items: Record<string, unknown>[],
  label: string,
  path: string,
  add: (code: string, message: string, itemPath?: string) => void,
): Set<string> {
  const ids = new Set<string>();
  for (const [index, item] of items.entries()) {
    const id = cleanText(item.id);
    if (!id) {
      add('ID_REQUIRED', `${label} ID 不能为空`, `${path}[${index}].id`);
      continue;
    }
    if (ids.has(id)) {
      add('DUPLICATE_ID', `${label} ID“${id}”重复`, `${path}[${index}].id`);
      continue;
    }
    ids.add(id);
  }
  return ids;
}

function isLocalTemplateAssetPath(value: unknown): value is string {
  const path = cleanText(value);
  return path.startsWith('/dashboard-templates/')
    && !path.includes('://')
    && !path.toLowerCase().includes('data:');
}

export function validateDashboardTemplateDefinition(
  definition: unknown,
): DashboardTemplateValidationResult {
  const diagnostics: DashboardTemplateDiagnostic[] = [];
  const add = (code: string, message: string, path?: string) => {
    diagnostics.push({ code, message, ...(path ? { path } : {}) });
  };

  if (!isRecord(definition)) {
    add('DEFINITION_REQUIRED', '模板定义必须是对象');
    return { valid: false, diagnostics };
  }

  if (!cleanText(definition.id)) add('ID_REQUIRED', '模板 ID 不能为空', 'id');
  if (!cleanText(definition.name)) add('NAME_REQUIRED', '模板名称不能为空', 'name');
  if (!Number.isInteger(definition.version) || Number(definition.version) <= 0) {
    add('VERSION_INVALID', '模板版本必须是正整数', 'version');
  }
  if (!cleanText(definition.fingerprint)) {
    add('FINGERPRINT_REQUIRED', '模板指纹不能为空', 'fingerprint');
  }

  const canvas = isRecord(definition.canvas) ? definition.canvas : {};
  if (canvas.width !== 1920 || canvas.height !== 1080 || canvas.grid !== 10) {
    add('CANVAS_INVALID', '模板画布必须固定为 1920×1080 且网格为 10', 'canvas');
  }

  const pages = recordArray(definition.pages);
  const analysisSlots = recordArray(definition.analysisSlots);
  const fieldRoles = recordArray(definition.fieldRoles);
  const filterContexts = recordArray(definition.filterContexts);
  const components = recordArray(definition.components);
  if (pages.length === 0) add('PAGES_REQUIRED', '模板至少需要一个页面', 'pages');

  const pageIds = addDuplicateIdDiagnostics(pages, '页面', 'pages', add);
  const slotIds = addDuplicateIdDiagnostics(analysisSlots, '分析槽', 'analysisSlots', add);
  const roleIds = addDuplicateIdDiagnostics(fieldRoles, '字段角色', 'fieldRoles', add);
  addDuplicateIdDiagnostics(filterContexts, '筛选上下文', 'filterContexts', add);
  const componentIds = addDuplicateIdDiagnostics(components, '组件', 'components', add);

  for (const [index, role] of fieldRoles.entries()) {
    const slotId = cleanText(role.analysisSlotId);
    if (!slotIds.has(slotId)) {
      add(
        'FIELD_ROLE_SLOT_MISSING',
        `字段角色“${cleanText(role.id)}”引用的分析槽“${slotId}”不存在`,
        `fieldRoles[${index}].analysisSlotId`,
      );
    }
  }

  for (const [index, context] of filterContexts.entries()) {
    const roleId = cleanText(context.roleId);
    if (!roleIds.has(roleId)) {
      add(
        'FILTER_CONTEXT_ROLE_MISSING',
        `筛选上下文“${cleanText(context.id)}”引用的字段角色“${roleId}”不存在`,
        `filterContexts[${index}].roleId`,
      );
    }
    const pageId = cleanText(context.pageId);
    if (context.scope === 'page' && (!pageId || !pageIds.has(pageId))) {
      add(
        'FILTER_CONTEXT_PAGE_MISSING',
        `页面级筛选上下文“${cleanText(context.id)}”必须引用有效页面`,
        `filterContexts[${index}].pageId`,
      );
    }
  }

  for (const [index, component] of components.entries()) {
    const componentId = cleanText(component.id);
    const pageId = cleanText(component.pageId);
    if (!pageIds.has(pageId)) {
      add(
        'COMPONENT_PAGE_MISSING',
        `组件“${componentId}”引用的页面“${pageId}”不存在`,
        `components[${index}].pageId`,
      );
    }

    const position = isRecord(component.position) ? component.position : {};
    const x = Number(position.x);
    const y = Number(position.y);
    const sizeX = Number(position.sizeX);
    const sizeY = Number(position.sizeY);
    const positionValid = [x, y, sizeX, sizeY].every(Number.isFinite)
      && x >= 0
      && y >= 0
      && sizeX > 0
      && sizeY > 0
      && x + sizeX <= 96
      && y + sizeY <= 54;
    if (!positionValid) {
      add(
        'COMPONENT_POSITION_INVALID',
        `组件“${componentId}”必须完整位于 96×54 画布网格内`,
        `components[${index}].position`,
      );
    }

    for (const roleId of stringArray(component.requiredRoleIds)) {
      if (!roleIds.has(roleId)) {
        add(
          'COMPONENT_ROLE_MISSING',
          `组件“${componentId}”引用的字段角色“${roleId}”不存在`,
          `components[${index}].requiredRoleIds`,
        );
      }
    }

    if (isRecord(component.filter)) {
      const filterRoleId = cleanText(component.filter.fieldRoleId);
      if (!roleIds.has(filterRoleId)) {
        add(
          'FILTER_ROLE_MISSING',
          `筛选组件“${componentId}”引用的字段角色“${filterRoleId}”不存在`,
          `components[${index}].filter.fieldRoleId`,
        );
      }
      for (const targetId of stringArray(component.filter.targetComponentIds)) {
        if (!componentIds.has(targetId)) {
          add(
            'FILTER_TARGET_MISSING',
            `筛选组件“${componentId}”引用的目标组件“${targetId}”不存在`,
            `components[${index}].filter.targetComponentIds`,
          );
        }
      }
    }

    if (!isRecord(component.chart)) continue;
    const chart = component.chart;
    const chartSlotId = cleanText(chart.analysisSlotId);
    if (!slotIds.has(chartSlotId)) {
      add(
        'CHART_SLOT_MISSING',
        `图表组件“${componentId}”引用的分析槽“${chartSlotId}”不存在`,
        `components[${index}].chart.analysisSlotId`,
      );
    }

    for (const [dimensionIndex, dimension] of recordArray(chart.dimensions).entries()) {
      const roleId = cleanText(dimension.fieldRoleId);
      if (!roleIds.has(roleId)) {
        add(
          'CHART_ROLE_MISSING',
          `图表组件“${componentId}”引用的字段角色“${roleId}”不存在`,
          `components[${index}].chart.dimensions[${dimensionIndex}].fieldRoleId`,
        );
      }
    }

    for (const [measureIndex, measure] of recordArray(chart.measures).entries()) {
      if (measure.kind === 'ratio') {
        const numeratorRoleId = cleanText(measure.numeratorRoleId);
        const denominatorRoleId = cleanText(measure.denominatorRoleId);
        if (!roleIds.has(numeratorRoleId)) {
          add(
            'CHART_ROLE_MISSING',
            `图表组件“${componentId}”引用的分子字段角色“${numeratorRoleId}”不存在`,
            `components[${index}].chart.measures[${measureIndex}].numeratorRoleId`,
          );
        }
        if (!roleIds.has(denominatorRoleId)) {
          add(
            'CHART_ROLE_MISSING',
            `图表组件“${componentId}”引用的分母字段角色“${denominatorRoleId}”不存在`,
            `components[${index}].chart.measures[${measureIndex}].denominatorRoleId`,
          );
        }
        if (numeratorRoleId && numeratorRoleId === denominatorRoleId) {
          add(
            'RATIO_ROLES_IDENTICAL',
            `比例指标“${cleanText(measure.id)}”的分子和分母字段角色不能相同`,
            `components[${index}].chart.measures[${measureIndex}]`,
          );
        }
        continue;
      }

      const roleId = cleanText(measure.fieldRoleId);
      if (!roleIds.has(roleId)) {
        add(
          'CHART_ROLE_MISSING',
          `图表组件“${componentId}”引用的字段角色“${roleId}”不存在`,
          `components[${index}].chart.measures[${measureIndex}].fieldRoleId`,
        );
      }
    }
  }

  const assets = isRecord(definition.assets) ? definition.assets : {};
  const entries = recordArray(assets.entries);
  const entryPaths = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    const path = cleanText(entry.path);
    if (!isLocalTemplateAssetPath(path)) {
      add(
        'ASSET_PATH_INVALID',
        `资源路径“${path}”必须位于 /dashboard-templates/`,
        `assets.entries[${index}].path`,
      );
      continue;
    }
    if (entryPaths.has(path)) {
      add('ASSET_ENTRY_DUPLICATE', `资源条目“${path}”重复`, `assets.entries[${index}].path`);
      continue;
    }
    entryPaths.add(path);
  }

  const declaredAssets: Array<{ path: unknown; location: string }> = [
    { path: assets.thumbnail, location: 'assets.thumbnail' },
    { path: assets.canvasBackground, location: 'assets.canvasBackground' },
    { path: assets.pageHeaderBackground, location: 'assets.pageHeaderBackground' },
    { path: canvas.backgroundImage, location: 'canvas.backgroundImage' },
  ];
  if (isRecord(assets.pageThumbnails)) {
    for (const [pageId, path] of Object.entries(assets.pageThumbnails)) {
      if (!pageIds.has(pageId)) {
        add(
          'PAGE_THUMBNAIL_PAGE_MISSING',
          `页面缩略图引用的页面“${pageId}”不存在`,
          `assets.pageThumbnails.${pageId}`,
        );
      }
      declaredAssets.push({ path, location: `assets.pageThumbnails.${pageId}` });
    }
  }

  for (const asset of declaredAssets) {
    if (asset.path === undefined || asset.path === null || asset.path === '') continue;
    const path = cleanText(asset.path);
    if (!isLocalTemplateAssetPath(path)) {
      add(
        'ASSET_PATH_INVALID',
        `资源路径“${path}”必须位于 /dashboard-templates/`,
        asset.location,
      );
      continue;
    }
    if (!entryPaths.has(path)) {
      add(
        'ASSET_ENTRY_MISSING',
        `资源路径“${path}”缺少清单条目`,
        asset.location,
      );
    }
  }

  return { valid: diagnostics.length === 0, diagnostics };
}

export function validateDashboardTemplateCatalog(
  definitions: readonly unknown[],
): DashboardTemplateValidationResult {
  const diagnostics: DashboardTemplateDiagnostic[] = [];
  const templateIds = new Set<string>();
  const fingerprints = new Set<string>();

  for (const [index, definition] of definitions.entries()) {
    const validation = validateDashboardTemplateDefinition(definition);
    diagnostics.push(...validation.diagnostics.map((item) => ({
      ...item,
      path: item.path ? `[${index}].${item.path}` : `[${index}]`,
    })));

    if (!isRecord(definition)) continue;
    const id = cleanText(definition.id);
    const fingerprint = cleanText(definition.fingerprint);
    if (id) {
      if (templateIds.has(id)) {
        diagnostics.push({
          code: 'DUPLICATE_TEMPLATE_ID',
          message: `模板 ID“${id}”重复`,
          path: `[${index}].id`,
        });
      }
      templateIds.add(id);
    }
    if (fingerprint) {
      if (fingerprints.has(fingerprint)) {
        diagnostics.push({
          code: 'DUPLICATE_TEMPLATE_FINGERPRINT',
          message: `模板指纹“${fingerprint}”重复`,
          path: `[${index}].fingerprint`,
        });
      }
      fingerprints.add(fingerprint);
    }
  }

  return { valid: diagnostics.length === 0, diagnostics };
}
