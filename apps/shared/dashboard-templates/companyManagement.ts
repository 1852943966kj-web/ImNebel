import type {
  DashboardTemplateDefinition,
  TemplateComponentBlueprint,
} from '../../../packages/schemas/src/index.js';
import {
  STANDARD_SINGLE_PAGE_LAYOUT,
  chartBlueprint,
  fieldRole,
  filterBlueprint,
  metricBlueprint,
  ratioMeasure,
  textBlueprint,
  valueMeasure,
} from './helpers.js';
import {
  resolveTemplateThumbnail,
  templateAssetEntries,
} from './assetManifest.js';

const LIGHT_HEADER = '/dashboard-templates/backgrounds/platform-operations-header.webp';
const COMPANY_BACKGROUND = '/dashboard-templates/backgrounds/company-command-dark.webp';
const PAGE_ID = 'overview';

function standardComponents(input: {
  title: string;
  scopeRoleId: string;
  scopeLabel: string;
  metrics: TemplateComponentBlueprint;
  chartA: TemplateComponentBlueprint;
  chartB: TemplateComponentBlueprint;
  chartC: TemplateComponentBlueprint;
  chartD: TemplateComponentBlueprint;
  table: TemplateComponentBlueprint;
}): TemplateComponentBlueprint[] {
  const data = [input.metrics, input.chartA, input.chartB, input.chartC, input.chartD, input.table];
  const targets = data.map((component) => component.id);
  return [
    textBlueprint({
      id: 'title',
      pageId: PAGE_ID,
      label: input.title,
      content: input.title,
      position: STANDARD_SINGLE_PAGE_LAYOUT.title,
    }),
    filterBlueprint({
      id: 'filter-date',
      pageId: PAGE_ID,
      label: '日期',
      position: STANDARD_SINGLE_PAGE_LAYOUT.date,
      contextKey: 'date',
      fieldRoleId: 'date',
      filterType: 'dateRange',
      targetComponentIds: targets,
    }),
    filterBlueprint({
      id: `filter-${input.scopeRoleId}`,
      pageId: PAGE_ID,
      label: input.scopeLabel,
      position: STANDARD_SINGLE_PAGE_LAYOUT.scope,
      contextKey: input.scopeRoleId,
      fieldRoleId: input.scopeRoleId,
      targetComponentIds: targets,
    }),
    ...data,
  ];
}

const managementData = {
  metrics: metricBlueprint({
    id: 'management-metrics',
    pageId: PAGE_ID,
    label: '经营核心指标',
    position: STANDARD_SINGLE_PAGE_LAYOUT.metrics,
    measures: [
      valueMeasure('revenue', 'revenue', 'SUM', '营业收入'),
      valueMeasure('profit', 'profit', 'SUM', '经营利润'),
      ratioMeasure({
        id: 'targetRate',
        numeratorRoleId: 'revenue',
        denominatorRoleId: 'targetRevenue',
        displayName: '目标完成率',
      }),
      valueMeasure('expense', 'expense', 'SUM', '费用支出'),
    ],
  }),
  chartA: chartBlueprint({
    id: 'department-contribution',
    pageId: PAGE_ID,
    label: '部门收入与利润',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartA,
    chartType: 'horizontalBar',
    dimensions: [{ fieldRoleId: 'department' }],
    measures: [
      valueMeasure('revenue', 'revenue', 'SUM', '收入'),
      valueMeasure('profit', 'profit', 'SUM', '利润'),
    ],
  }),
  chartB: chartBlueprint({
    id: 'revenue-target',
    pageId: PAGE_ID,
    label: '收入目标进度',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartB,
    chartType: 'gauge',
    dimensions: [],
    measures: [
      valueMeasure('revenue', 'revenue', 'SUM', '当前收入'),
      valueMeasure('targetRevenue', 'targetRevenue', 'SUM', '目标收入'),
    ],
  }),
  chartC: chartBlueprint({
    id: 'management-trend',
    pageId: PAGE_ID,
    label: '收入利润趋势',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartC,
    chartType: 'combo',
    dimensions: [{ fieldRoleId: 'date' }],
    measures: [
      valueMeasure('revenue', 'revenue', 'SUM', '收入'),
      valueMeasure('profit', 'profit', 'SUM', '利润'),
    ],
    lineMeasureIds: ['profit'],
  }),
  chartD: chartBlueprint({
    id: 'expense-composition',
    pageId: PAGE_ID,
    label: '费用结构',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartD,
    chartType: 'pie',
    dimensions: [{ fieldRoleId: 'expenseType' }],
    measures: [valueMeasure('expense', 'expense', 'SUM', '费用')],
  }),
  table: chartBlueprint({
    id: 'department-ranking',
    pageId: PAGE_ID,
    label: '部门经营明细',
    position: STANDARD_SINGLE_PAGE_LAYOUT.table,
    chartType: 'table',
    dimensions: [{ fieldRoleId: 'department' }],
    measures: [
      valueMeasure('revenue', 'revenue', 'SUM', '收入'),
      valueMeasure('profit', 'profit', 'SUM', '利润'),
      valueMeasure('targetRevenue', 'targetRevenue', 'SUM', '目标收入'),
    ],
  }),
};

const managementThumbnail = resolveTemplateThumbnail('management-overview', LIGHT_HEADER);

export const MANAGEMENT_OVERVIEW_TEMPLATE: DashboardTemplateDefinition = {
  id: 'management-overview',
  version: 1,
  name: '经营管理总览',
  description: '聚合收入、利润、目标进度、部门贡献和费用结构的经营管理看板。',
  industry: 'company-management',
  style: 'business-management',
  form: 'single-page',
  themeId: 'business-management-light',
  canvas: {
    width: 1920,
    height: 1080,
    grid: 10,
    backgroundImage: LIGHT_HEADER,
    backgroundFit: 'fill',
    backgroundPosition: 'top center',
    backgroundImageHeight: 160,
  },
  pages: [{ id: PAGE_ID, name: '经营总览', order: 1 }],
  analysisSlots: [{ id: 'main', label: '经营分析表', required: true }],
  fieldRoles: [
    fieldRole({ id: 'date', label: '日期', role: 'dimension', expectedTypes: ['date', 'datetime'], aliases: ['统计日期', '月份'] }),
    fieldRole({ id: 'department', label: '部门', role: 'dimension', expectedTypes: ['string'], aliases: ['组织', '事业部'] }),
    fieldRole({ id: 'expenseType', label: '费用类型', role: 'dimension', expectedTypes: ['string'], aliases: ['费用科目'] }),
    fieldRole({ id: 'revenue', label: '营业收入', role: 'ratio-numerator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['收入'] }),
    fieldRole({ id: 'targetRevenue', label: '目标收入', role: 'ratio-denominator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['收入目标'] }),
    fieldRole({ id: 'profit', label: '经营利润', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['利润'] }),
    fieldRole({ id: 'expense', label: '费用支出', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['费用'] }),
  ],
  filterContexts: [
    { id: 'date', label: '日期', roleId: 'date', scope: 'global' },
    { id: 'department', label: '部门', roleId: 'department', scope: 'global' },
  ],
  assets: {
    thumbnail: managementThumbnail,
    pageHeaderBackground: LIGHT_HEADER,
    entries: templateAssetEntries([managementThumbnail, LIGHT_HEADER]),
  },
  demoFixtureId: 'management-overview',
  components: standardComponents({
    title: '经营管理总览',
    scopeRoleId: 'department',
    scopeLabel: '部门',
    ...managementData,
  }),
  fingerprint: 'management-overview-v1',
};

const talentData = {
  metrics: metricBlueprint({
    id: 'talent-metrics',
    pageId: PAGE_ID,
    label: '组织人才指标',
    position: STANDARD_SINGLE_PAGE_LAYOUT.metrics,
    measures: [
      valueMeasure('authorizedHeadcount', 'authorizedHeadcount', 'SUM', '核定编制'),
      valueMeasure('headcount', 'headcount', 'SUM', '在岗人数'),
      valueMeasure('hires', 'hires', 'SUM', '入职人数'),
      valueMeasure('leavers', 'leavers', 'SUM', '离职人数'),
      valueMeasure('promotions', 'promotions', 'SUM', '晋升人数'),
    ],
  }),
  chartA: chartBlueprint({
    id: 'department-headcount',
    pageId: PAGE_ID,
    label: '部门人数',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartA,
    chartType: 'horizontalBar',
    dimensions: [{ fieldRoleId: 'department' }],
    measures: [valueMeasure('headcount', 'headcount', 'SUM', '人数')],
  }),
  chartB: chartBlueprint({
    id: 'tenure-distribution',
    pageId: PAGE_ID,
    label: '司龄结构',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartB,
    chartType: 'bar',
    dimensions: [{ fieldRoleId: 'tenureBand' }],
    measures: [valueMeasure('headcount', 'headcount', 'SUM', '人数')],
  }),
  chartC: chartBlueprint({
    id: 'talent-flow',
    pageId: PAGE_ID,
    label: '人才流动趋势',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartC,
    chartType: 'combo',
    dimensions: [{ fieldRoleId: 'date' }],
    measures: [
      valueMeasure('hires', 'hires', 'SUM', '入职'),
      valueMeasure('leavers', 'leavers', 'SUM', '离职'),
    ],
    lineMeasureIds: ['leavers'],
  }),
  chartD: chartBlueprint({
    id: 'rank-distribution',
    pageId: PAGE_ID,
    label: '职级结构',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartD,
    chartType: 'pie',
    dimensions: [{ fieldRoleId: 'rank' }],
    measures: [valueMeasure('headcount', 'headcount', 'SUM', '人数')],
  }),
  table: chartBlueprint({
    id: 'talent-detail',
    pageId: PAGE_ID,
    label: '人员明细',
    position: STANDARD_SINGLE_PAGE_LAYOUT.table,
    chartType: 'table',
    dimensions: [
      { fieldRoleId: 'employee' },
      { fieldRoleId: 'department' },
      { fieldRoleId: 'rank' },
      { fieldRoleId: 'tenureBand' },
      { fieldRoleId: 'status' },
    ],
    measures: [],
  }),
};

const talentThumbnail = resolveTemplateThumbnail('organization-talent-landscape', COMPANY_BACKGROUND);

export const ORGANIZATION_TALENT_TEMPLATE: DashboardTemplateDefinition = {
  id: 'organization-talent-landscape',
  version: 1,
  name: '组织人才态势',
  description: '呈现编制、在岗、入离职、晋升和人员结构的组织人才驾驶舱。',
  industry: 'company-management',
  style: 'immersive-dark',
  form: 'fixed-screen',
  themeId: 'smart-data',
  canvas: {
    width: 1920,
    height: 1080,
    grid: 10,
    backgroundImage: COMPANY_BACKGROUND,
    backgroundFit: 'cover',
    backgroundPosition: 'center',
    backgroundOverlay: 'rgba(2, 14, 25, 0.34)',
  },
  pages: [{ id: PAGE_ID, name: '人才态势', order: 1 }],
  analysisSlots: [{ id: 'main', label: '人才分析表', required: true }],
  fieldRoles: [
    fieldRole({ id: 'date', label: '日期', role: 'dimension', expectedTypes: ['date', 'datetime'], aliases: ['统计日期', '月份'] }),
    fieldRole({ id: 'department', label: '部门', role: 'dimension', expectedTypes: ['string'], aliases: ['组织', '事业部'] }),
    fieldRole({ id: 'tenureBand', label: '司龄段', role: 'dimension', expectedTypes: ['string'], aliases: ['司龄'] }),
    fieldRole({ id: 'rank', label: '职级', role: 'dimension', expectedTypes: ['string'], aliases: ['岗位职级'] }),
    fieldRole({ id: 'employee', label: '员工', role: 'dimension', expectedTypes: ['string'], aliases: ['员工姓名', '人员'] }),
    fieldRole({ id: 'status', label: '状态', role: 'dimension', expectedTypes: ['string'], aliases: ['在职状态'] }),
    fieldRole({ id: 'authorizedHeadcount', label: '核定编制', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['编制数'] }),
    fieldRole({ id: 'headcount', label: '在岗人数', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['人数'] }),
    fieldRole({ id: 'hires', label: '入职人数', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['入职'] }),
    fieldRole({ id: 'leavers', label: '离职人数', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['离职'] }),
    fieldRole({ id: 'promotions', label: '晋升人数', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['晋升'] }),
  ],
  filterContexts: [
    { id: 'date', label: '日期', roleId: 'date', scope: 'global' },
    { id: 'department', label: '部门', roleId: 'department', scope: 'global' },
  ],
  assets: {
    thumbnail: talentThumbnail,
    canvasBackground: COMPANY_BACKGROUND,
    entries: templateAssetEntries([talentThumbnail, COMPANY_BACKGROUND]),
  },
  demoFixtureId: 'organization-talent-landscape',
  components: standardComponents({
    title: '组织人才态势',
    scopeRoleId: 'department',
    scopeLabel: '部门',
    ...talentData,
  }),
  fingerprint: 'organization-talent-landscape-v1',
};

export const COMPANY_MANAGEMENT_TEMPLATES = [
  MANAGEMENT_OVERVIEW_TEMPLATE,
  ORGANIZATION_TALENT_TEMPLATE,
] as const;
