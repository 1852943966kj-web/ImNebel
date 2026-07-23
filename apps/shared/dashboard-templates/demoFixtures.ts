import type {
  ChartDataResult,
  DashboardTemplateDefinition,
  DashboardTemplateDemoFixture,
  TemplateComponentBlueprint,
  TemplateMeasureBlueprint,
} from '../../../packages/schemas/src/index.js';
import { DASHBOARD_TEMPLATE_CATALOG } from './catalog.js';

export const TEMPLATE_DEMO_ANCHORS = Object.freeze({
  ecommerceCommand: {
    netSales: 1_653_700,
    refundAmount: 311_800,
    netProfit: -564_500,
    grossProfit: 1_341_800,
    targetSales: 1_922_907,
    shopCount: 22,
  },
  platformOverview: {
    gmv: 16_507_500,
    netSales: 14_780_900,
    refundAmount: 1_726_600,
    refundRate: 10.46,
    averageOrderValue: 58.19,
    customerUnitPrice: 81.12,
  },
  management: {
    revenue: 8_640_000,
    profit: 2_180_000,
    targetRevenue: 9_200_000,
    expense: 1_360_000,
  },
  media: {
    users: 2_038_486,
    views: 8_430_000,
    interactions: 624_000,
    conversions: 83_400,
  },
});

const anchorByTemplate: Record<string, Record<string, number>> = {
  'product-operations-overview': TEMPLATE_DEMO_ANCHORS.platformOverview,
  'omnichannel-business-monitor': TEMPLATE_DEMO_ANCHORS.ecommerceCommand,
  'management-overview': TEMPLATE_DEMO_ANCHORS.management,
  'organization-talent-landscape': TEMPLATE_DEMO_ANCHORS.management,
  'content-growth-analysis': TEMPLATE_DEMO_ANCHORS.media,
  'media-command-center': TEMPLATE_DEMO_ANCHORS.media,
  'ecommerce-operations-command': TEMPLATE_DEMO_ANCHORS.ecommerceCommand,
  'platform-operations-overview': TEMPLATE_DEMO_ANCHORS.platformOverview,
};

const dimensionValues: Record<string, string[]> = {
  date: ['2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01'],
  datetime: ['2026-07-12 09:00', '2026-07-12 10:00', '2026-07-12 11:00', '2026-07-12 12:00'],
  platform: ['天猫', '京东', '抖音电商', '微信小店'],
  store: ['华东旗舰店', '华南旗舰店', '内容专营店', '会员店'],
  category: ['家居', '食品', '数码', '美妆'],
  owner: ['张宁', '李娜', '王强', '陈晨'],
  campaign: ['年度盛典', '会员日', '新品季', '品牌周'],
  channel: ['自然流量', '搜索广告', '内容推荐', '达人分销'],
  region: ['华东', '华南', '华北', '西南'],
  product: ['核心单品 A', '增长单品 B', '潜力单品 C', '长尾单品 D'],
  conversionStage: ['曝光', '访问', '加购', '支付'],
  stockAgeBand: ['0-30 天', '31-60 天', '61-90 天', '90 天以上'],
  department: ['零售事业部', '产品中心', '供应链中心', '客户中心'],
  expenseType: ['市场费用', '人员费用', '履约费用', '管理费用'],
  tenureBand: ['1 年以内', '1-3 年', '3-5 年', '5 年以上'],
  rank: ['专业序列', '高级专业', '管理序列', '专家序列'],
  employee: ['员工 A', '员工 B', '员工 C', '员工 D'],
  status: ['在岗', '在岗', '试用', '调岗'],
  ageGroup: ['18-24 岁', '25-34 岁', '35-44 岁', '45 岁以上'],
  durationBand: ['3 分钟内', '3-10 分钟', '10-30 分钟', '30 分钟以上'],
  scene: ['通勤', '居家', '午间', '夜间'],
  contentType: ['短视频', '直播', '图文', '专题'],
  content: ['增长内容 A', '热点内容 B', '专题内容 C', '常青内容 D'],
};

const filterOptions: Record<string, Array<{ label: string; value: unknown }>> = {
  date: [{ label: '近 30 天', value: ['2026-06-13', '2026-07-12'] }],
  platform: [
    { label: '天猫', value: '天猫' },
    { label: '京东', value: '京东' },
    { label: '抖音电商', value: '抖音电商' },
  ],
  store: [
    { label: '华东旗舰店', value: '华东旗舰店' },
    { label: '华南旗舰店', value: '华南旗舰店' },
  ],
  category: [
    { label: '家居', value: '家居' },
    { label: '数码', value: '数码' },
  ],
  owner: [
    { label: '张宁', value: '张宁' },
    { label: '李娜', value: '李娜' },
  ],
  department: [
    { label: '零售事业部', value: '零售事业部' },
    { label: '产品中心', value: '产品中心' },
  ],
  channel: [
    { label: '自然流量', value: '自然流量' },
    { label: '内容推荐', value: '内容推荐' },
  ],
  region: [
    { label: '华东', value: '华东' },
    { label: '华南', value: '华南' },
  ],
};

function stableNumber(key: string, rowIndex: number): number {
  let hash = 2166136261;
  for (const character of key) {
    hash ^= character.codePointAt(0) || 0;
    hash = Math.imul(hash, 16777619);
  }
  const base = 8_000 + Math.abs(hash % 92_000);
  return Math.round(base * (1 - rowIndex * 0.11));
}

function dimensionValue(roleId: string, rowIndex: number): string {
  const values = dimensionValues[roleId] || [`${roleId} A`, `${roleId} B`, `${roleId} C`, `${roleId} D`];
  return values[rowIndex % values.length];
}

function operandValue(
  roleId: string,
  rowIndex: number,
  anchors: Record<string, number>,
): number {
  const anchor = anchors[roleId];
  return anchor === undefined
    ? stableNumber(roleId, rowIndex)
    : Number((anchor * (1 - rowIndex * 0.08)).toFixed(2));
}

function measureValue(
  measure: TemplateMeasureBlueprint,
  rowIndex: number,
  anchors: Record<string, number>,
): { value: number; operands: Record<string, number> } {
  if (measure.kind === 'value') {
    const value = operandValue(measure.fieldRoleId, rowIndex, anchors);
    return { value, operands: { [measure.fieldRoleId]: value } };
  }
  const numerator = operandValue(measure.numeratorRoleId, rowIndex, anchors);
  const denominator = operandValue(measure.denominatorRoleId, rowIndex, anchors);
  const anchoredValue = anchors[measure.id];
  const value = anchoredValue === undefined
    ? denominator === 0 ? 0 : numerator / denominator * measure.multiplier
    : anchoredValue * (1 - rowIndex * 0.03);
  return {
    value: Number(value.toFixed(2)),
    operands: {
      [measure.numeratorRoleId]: numerator,
      [measure.denominatorRoleId]: denominator,
    },
  };
}

function buildDemoResult(
  template: DashboardTemplateDefinition,
  component: TemplateComponentBlueprint,
): ChartDataResult {
  const chart = component.chart;
  if (!chart) throw new Error(`Data component is missing a chart blueprint: ${template.id}/${component.id}`);
  const anchors = anchorByTemplate[template.id] || {};
  const rowCount = chart.dimensions.length > 0 ? 4 : 1;
  const rows = Array.from({ length: rowCount }, (_, rowIndex) => {
    const row: Record<string, unknown> = {};
    for (const dimension of chart.dimensions) {
      row[dimension.fieldRoleId] = dimensionValue(dimension.fieldRoleId, rowIndex);
    }
    for (const measure of chart.measures) {
      const normalized = measureValue(measure, rowIndex, anchors);
      Object.assign(row, normalized.operands);
      row[measure.id] = normalized.value;
    }
    return row;
  });
  const categoryRoleId = chart.dimensions[0]?.fieldRoleId;
  const categories = categoryRoleId
    ? rows.map((row) => String(row[categoryRoleId] ?? ''))
    : [];
  const series = chart.measures.map((measure) => ({
    name: measure.id,
    data: rows.map((row) => Number(row[measure.id])),
  }));
  return {
    chartId: component.id,
    state: 'ready',
    rows,
    categories,
    series,
    diagnostics: [],
    sourceFingerprint: `template-demo:${template.id}:${component.id}`,
  };
}

function buildFixture(template: DashboardTemplateDefinition): DashboardTemplateDemoFixture {
  const componentResults = Object.fromEntries(template.components.flatMap((component) => (
    component.kind === 'chart' || component.kind === 'metricCard' || component.kind === 'table'
      ? [[component.id, buildDemoResult(template, component)]]
      : []
  )));
  const contextOptions = Object.fromEntries(template.filterContexts.map((context) => [
    context.id,
    (filterOptions[context.id] || [
      { label: '全部', value: 'all' },
      { label: '重点范围', value: 'focus' },
    ]).map((option) => ({ ...option })),
  ]));
  return {
    id: template.demoFixtureId,
    componentResults,
    filterOptions: contextOptions,
  };
}

export const DASHBOARD_TEMPLATE_DEMO_FIXTURES = Object.freeze(
  DASHBOARD_TEMPLATE_CATALOG.map(buildFixture),
);

const fixtureById = new Map(DASHBOARD_TEMPLATE_DEMO_FIXTURES.map((fixture) => [fixture.id, fixture]));

export function getDashboardTemplateDemoFixture(id: string) {
  return fixtureById.get(id);
}
