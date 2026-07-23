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
  resolveTemplatePageThumbnails,
  resolveTemplateThumbnail,
  templateAssetEntries,
} from './assetManifest.js';

const LIGHT_HEADER = '/dashboard-templates/backgrounds/platform-operations-header.webp';
const COMMERCE_BACKGROUND = '/dashboard-templates/backgrounds/commerce-command-dark.webp';
const STANDARD_PAGE_ID = 'overview';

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
      pageId: STANDARD_PAGE_ID,
      label: input.title,
      content: input.title,
      position: STANDARD_SINGLE_PAGE_LAYOUT.title,
    }),
    filterBlueprint({
      id: 'filter-date',
      pageId: STANDARD_PAGE_ID,
      label: '日期',
      position: STANDARD_SINGLE_PAGE_LAYOUT.date,
      contextKey: 'date',
      fieldRoleId: 'date',
      filterType: 'dateRange',
      targetComponentIds: targets,
    }),
    filterBlueprint({
      id: `filter-${input.scopeRoleId}`,
      pageId: STANDARD_PAGE_ID,
      label: input.scopeLabel,
      position: STANDARD_SINGLE_PAGE_LAYOUT.scope,
      contextKey: input.scopeRoleId,
      fieldRoleId: input.scopeRoleId,
      targetComponentIds: targets,
    }),
    ...data,
  ];
}

const productData = {
  metrics: metricBlueprint({
    id: 'product-metrics',
    pageId: STANDARD_PAGE_ID,
    label: '商品经营指标',
    position: STANDARD_SINGLE_PAGE_LAYOUT.metrics,
    measures: [
      valueMeasure('gmv', 'gmv', 'SUM', '成交金额'),
      valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
      valueMeasure('grossProfit', 'grossProfit', 'SUM', '毛利润'),
      valueMeasure('orders', 'orders', 'SUM', '订单数'),
    ],
  }),
  chartA: chartBlueprint({
    id: 'campaign-profit',
    pageId: STANDARD_PAGE_ID,
    label: '促销活动利润',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartA,
    chartType: 'horizontalBar',
    dimensions: [{ fieldRoleId: 'campaign' }],
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
      valueMeasure('grossProfit', 'grossProfit', 'SUM', '毛利润'),
    ],
  }),
  chartB: chartBlueprint({
    id: 'category-mix',
    pageId: STANDARD_PAGE_ID,
    label: '品类销售与毛利率',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartB,
    chartType: 'combo',
    dimensions: [{ fieldRoleId: 'category' }],
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
      ratioMeasure({
        id: 'marginRatio',
        numeratorRoleId: 'grossProfit',
        denominatorRoleId: 'netSales',
        displayName: '毛利率',
      }),
    ],
    lineMeasureIds: ['marginRatio'],
  }),
  chartC: chartBlueprint({
    id: 'daily-sales-trend',
    pageId: STANDARD_PAGE_ID,
    label: '每日销售趋势',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartC,
    chartType: 'combo',
    dimensions: [{ fieldRoleId: 'date' }],
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
      valueMeasure('orders', 'orders', 'SUM', '订单数'),
    ],
    lineMeasureIds: ['orders'],
  }),
  chartD: chartBlueprint({
    id: 'channel-performance',
    pageId: STANDARD_PAGE_ID,
    label: '渠道表现',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartD,
    chartType: 'bar',
    dimensions: [{ fieldRoleId: 'channel' }],
    measures: [valueMeasure('netSales', 'netSales', 'SUM', '净销售额')],
  }),
  table: chartBlueprint({
    id: 'campaign-detail',
    pageId: STANDARD_PAGE_ID,
    label: '活动经营明细',
    position: STANDARD_SINGLE_PAGE_LAYOUT.table,
    chartType: 'table',
    dimensions: [{ fieldRoleId: 'campaign' }],
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
      valueMeasure('grossProfit', 'grossProfit', 'SUM', '毛利润'),
      valueMeasure('orders', 'orders', 'SUM', '订单数'),
    ],
  }),
};

const productThumbnail = resolveTemplateThumbnail('product-operations-overview', LIGHT_HEADER);

export const PRODUCT_OPERATIONS_TEMPLATE: DashboardTemplateDefinition = {
  id: 'product-operations-overview',
  version: 1,
  name: '商品运营总览',
  description: '聚合成交、净销售、毛利润、订单、品类和活动表现的商品运营看板。',
  industry: 'ecommerce',
  style: 'clear-operations',
  form: 'single-page',
  themeId: 'platform-operations-light',
  canvas: {
    width: 1920,
    height: 1080,
    grid: 10,
    backgroundImage: LIGHT_HEADER,
    backgroundFit: 'fill',
    backgroundPosition: 'top center',
    backgroundImageHeight: 160,
  },
  pages: [{ id: STANDARD_PAGE_ID, name: '商品运营', order: 1 }],
  analysisSlots: [{ id: 'main', label: '商品经营分析表', required: true }],
  fieldRoles: [
    fieldRole({ id: 'date', label: '日期', role: 'dimension', expectedTypes: ['date', 'datetime'], aliases: ['统计日期', '下单日期'] }),
    fieldRole({ id: 'category', label: '品类', role: 'dimension', expectedTypes: ['string'], aliases: ['商品品类', '类目'] }),
    fieldRole({ id: 'campaign', label: '活动', role: 'dimension', expectedTypes: ['string'], aliases: ['促销活动', '营销活动'] }),
    fieldRole({ id: 'channel', label: '渠道', role: 'dimension', expectedTypes: ['string'], aliases: ['销售渠道', '平台'] }),
    fieldRole({ id: 'gmv', label: '成交金额', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['GMV', '销售额'] }),
    fieldRole({ id: 'netSales', label: '净销售额', role: 'ratio-denominator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['净成交额'] }),
    fieldRole({ id: 'grossProfit', label: '毛利润', role: 'ratio-numerator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['毛利额'] }),
    fieldRole({ id: 'orders', label: '订单数', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['订单量'] }),
  ],
  filterContexts: [
    { id: 'date', label: '日期', roleId: 'date', scope: 'global' },
    { id: 'category', label: '品类', roleId: 'category', scope: 'global' },
  ],
  assets: {
    thumbnail: productThumbnail,
    pageHeaderBackground: LIGHT_HEADER,
    entries: templateAssetEntries([productThumbnail, LIGHT_HEADER]),
  },
  demoFixtureId: 'product-operations-overview',
  components: standardComponents({
    title: '商品运营总览',
    scopeRoleId: 'category',
    scopeLabel: '品类',
    ...productData,
  }),
  fingerprint: 'product-operations-overview-v1',
};

const omnichannelData = {
  metrics: metricBlueprint({
    id: 'omnichannel-metrics',
    pageId: STANDARD_PAGE_ID,
    label: '全域经营指标',
    position: STANDARD_SINGLE_PAGE_LAYOUT.metrics,
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
      valueMeasure('grossProfit', 'grossProfit', 'SUM', '毛利润'),
      ratioMeasure({
        id: 'targetRate',
        numeratorRoleId: 'netSales',
        denominatorRoleId: 'targetSales',
        displayName: '销售达成率',
      }),
      valueMeasure('buyers', 'buyers', 'SUM', '买家数'),
    ],
  }),
  chartA: chartBlueprint({
    id: 'regional-sales',
    pageId: STANDARD_PAGE_ID,
    label: '区域销售表现',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartA,
    chartType: 'bar',
    dimensions: [{ fieldRoleId: 'region' }],
    measures: [valueMeasure('netSales', 'netSales', 'SUM', '净销售额')],
  }),
  chartB: chartBlueprint({
    id: 'channel-buyers',
    pageId: STANDARD_PAGE_ID,
    label: '渠道销售与买家',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartB,
    chartType: 'combo',
    dimensions: [{ fieldRoleId: 'channel' }],
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
      valueMeasure('buyers', 'buyers', 'SUM', '买家数'),
    ],
    lineMeasureIds: ['buyers'],
  }),
  chartC: chartBlueprint({
    id: 'product-ranking',
    pageId: STANDARD_PAGE_ID,
    label: '商品销售排行',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartC,
    chartType: 'horizontalBar',
    dimensions: [{ fieldRoleId: 'product' }],
    measures: [valueMeasure('netSales', 'netSales', 'SUM', '净销售额')],
  }),
  chartD: chartBlueprint({
    id: 'sales-target',
    pageId: STANDARD_PAGE_ID,
    label: '销售目标进度',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartD,
    chartType: 'gauge',
    dimensions: [],
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '当前销售'),
      valueMeasure('targetSales', 'targetSales', 'SUM', '销售目标'),
    ],
  }),
  table: chartBlueprint({
    id: 'product-inventory-detail',
    pageId: STANDARD_PAGE_ID,
    label: '商品经营明细',
    position: STANDARD_SINGLE_PAGE_LAYOUT.table,
    chartType: 'table',
    dimensions: [{ fieldRoleId: 'product' }],
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
      valueMeasure('targetSales', 'targetSales', 'SUM', '销售目标'),
      valueMeasure('inventoryAmount', 'inventoryAmount', 'SUM', '库存金额'),
    ],
  }),
};

const omnichannelThumbnail = resolveTemplateThumbnail('omnichannel-business-monitor', COMMERCE_BACKGROUND);

export const OMNICHANNEL_MONITOR_TEMPLATE: DashboardTemplateDefinition = {
  id: 'omnichannel-business-monitor',
  version: 1,
  name: '全域经营监控',
  description: '监控区域、渠道、商品、目标进度与库存风险的全域经营大屏。',
  industry: 'ecommerce',
  style: 'immersive-dark',
  form: 'fixed-screen',
  themeId: 'smart-data',
  canvas: {
    width: 1920,
    height: 1080,
    grid: 10,
    backgroundImage: COMMERCE_BACKGROUND,
    backgroundFit: 'cover',
    backgroundPosition: 'center',
    backgroundOverlay: 'rgba(2, 14, 25, 0.38)',
  },
  pages: [{ id: STANDARD_PAGE_ID, name: '全域经营', order: 1 }],
  analysisSlots: [{ id: 'main', label: '全域经营分析表', required: true }],
  fieldRoles: [
    fieldRole({ id: 'date', label: '日期', role: 'dimension', expectedTypes: ['date', 'datetime'], aliases: ['统计日期', '下单日期'] }),
    fieldRole({ id: 'region', label: '区域', role: 'dimension', expectedTypes: ['string'], aliases: ['地区', '大区'] }),
    fieldRole({ id: 'channel', label: '渠道', role: 'dimension', expectedTypes: ['string'], aliases: ['销售渠道', '平台'] }),
    fieldRole({ id: 'product', label: '商品', role: 'dimension', expectedTypes: ['string'], aliases: ['商品名称', 'SKU'] }),
    fieldRole({ id: 'netSales', label: '净销售额', role: 'ratio-numerator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['净成交额'] }),
    fieldRole({ id: 'targetSales', label: '销售目标', role: 'ratio-denominator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['目标销售额'] }),
    fieldRole({ id: 'grossProfit', label: '毛利润', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['毛利额'] }),
    fieldRole({ id: 'buyers', label: '买家数', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['支付买家数'] }),
    fieldRole({ id: 'inventoryAmount', label: '库存金额', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['库存价值'] }),
  ],
  filterContexts: [
    { id: 'date', label: '日期', roleId: 'date', scope: 'global' },
    { id: 'region', label: '区域', roleId: 'region', scope: 'global' },
  ],
  assets: {
    thumbnail: omnichannelThumbnail,
    canvasBackground: COMMERCE_BACKGROUND,
    entries: templateAssetEntries([omnichannelThumbnail, COMMERCE_BACKGROUND]),
  },
  demoFixtureId: 'omnichannel-business-monitor',
  components: standardComponents({
    title: '全域经营监控',
    scopeRoleId: 'region',
    scopeLabel: '区域',
    ...omnichannelData,
  }),
  fingerprint: 'omnichannel-business-monitor-v1',
};

const commandDataIds = [
  'category-sales-ranking',
  'category-margin-fee',
  'business-results',
  'hero-target',
  'sales-target-trend',
  'fee-rate-trend',
  'owner-sales-ranking',
  'owner-target-rate',
  'category-detail',
];

const commandDataComponents: TemplateComponentBlueprint[] = [
  chartBlueprint({
    id: 'category-sales-ranking',
    pageId: 'overview',
    label: '品类销售额排行',
    position: { x: 1, y: 5, sizeX: 24, sizeY: 14 },
    chartType: 'horizontalBar',
    dimensions: [{ fieldRoleId: 'category' }],
    measures: [valueMeasure('netSales', 'netSales', 'SUM', '销售额')],
  }),
  chartBlueprint({
    id: 'category-margin-fee',
    pageId: 'overview',
    label: '品类毛利率/费率对比',
    position: { x: 1, y: 20, sizeX: 24, sizeY: 14 },
    chartType: 'bar',
    dimensions: [{ fieldRoleId: 'category' }],
    measures: [
      ratioMeasure({
        id: 'marginRate',
        numeratorRoleId: 'grossProfit',
        denominatorRoleId: 'netSales',
        displayName: '毛利率',
      }),
      ratioMeasure({
        id: 'feeRate',
        numeratorRoleId: 'feeAmount',
        denominatorRoleId: 'netSales',
        displayName: '费率',
      }),
    ],
  }),
  chartBlueprint({
    id: 'fee-rate-trend',
    pageId: 'overview',
    label: '费用率趋势',
    position: { x: 1, y: 35, sizeX: 24, sizeY: 18 },
    chartType: 'line',
    dimensions: [{ fieldRoleId: 'date' }],
    measures: [
      ratioMeasure({
        id: 'feeRate',
        numeratorRoleId: 'feeAmount',
        denominatorRoleId: 'netSales',
        displayName: '费率',
      }),
    ],
  }),
  metricBlueprint({
    id: 'business-results',
    pageId: 'overview',
    label: '销售额 vs 销售目标',
    position: { x: 26, y: 5, sizeX: 43, sizeY: 16 },
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '销售额'),
      valueMeasure('targetSales', 'targetSales', 'SUM', '销售目标'),
      ratioMeasure({
        id: 'targetRate',
        numeratorRoleId: 'netSales',
        denominatorRoleId: 'targetSales',
        displayName: '销售目标完成度',
      }),
      valueMeasure('grossProfit', 'grossProfit', 'SUM', '毛利额'),
    ],
  }),
  metricBlueprint({
    id: 'hero-target',
    pageId: 'overview',
    label: '经营效率指标',
    position: { x: 26, y: 22, sizeX: 43, sizeY: 11 },
    measures: [
      valueMeasure('feeAmount', 'feeAmount', 'SUM', '费用额'),
      ratioMeasure({
        id: 'feeRate',
        numeratorRoleId: 'feeAmount',
        denominatorRoleId: 'netSales',
        displayName: '费率',
      }),
      valueMeasure('orders', 'orders', 'SUM', '订单数'),
      valueMeasure('averageOrderValue', 'averageOrderValue', 'AVG', '客单价'),
    ],
  }),
  chartBlueprint({
    id: 'sales-target-trend',
    pageId: 'overview',
    label: '销售额与目标趋势',
    position: { x: 26, y: 34, sizeX: 43, sizeY: 19 },
    chartType: 'combo',
    dimensions: [{ fieldRoleId: 'date' }],
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '销售额'),
      valueMeasure('targetSales', 'targetSales', 'SUM', '销售目标'),
    ],
    lineMeasureIds: ['targetSales'],
  }),
  chartBlueprint({
    id: 'owner-sales-ranking',
    pageId: 'overview',
    label: '人员/负责人销售贡献排行',
    position: { x: 71, y: 5, sizeX: 24, sizeY: 15 },
    chartType: 'horizontalBar',
    dimensions: [{ fieldRoleId: 'owner' }],
    measures: [valueMeasure('netSales', 'netSales', 'SUM', '销售额')],
  }),
  chartBlueprint({
    id: 'owner-target-rate',
    pageId: 'overview',
    label: '人员目标完成度',
    position: { x: 71, y: 21, sizeX: 24, sizeY: 13 },
    chartType: 'horizontalBar',
    dimensions: [{ fieldRoleId: 'owner' }],
    measures: [
      ratioMeasure({
        id: 'targetRate',
        numeratorRoleId: 'netSales',
        denominatorRoleId: 'targetSales',
        displayName: '完成度',
      }),
    ],
  }),
  chartBlueprint({
    id: 'category-detail',
    pageId: 'overview',
    label: '品类经营明细表',
    position: { x: 71, y: 35, sizeX: 24, sizeY: 18 },
    chartType: 'table',
    dimensions: [{ fieldRoleId: 'category' }],
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '销售额'),
      valueMeasure('targetSales', 'targetSales', 'SUM', '销售目标'),
      ratioMeasure({
        id: 'targetRate',
        numeratorRoleId: 'netSales',
        denominatorRoleId: 'targetSales',
        displayName: '完成度',
      }),
      valueMeasure('grossProfit', 'grossProfit', 'SUM', '毛利额'),
      ratioMeasure({
        id: 'feeRate',
        numeratorRoleId: 'feeAmount',
        denominatorRoleId: 'netSales',
        displayName: '费率',
      }),
    ],
  }),
];

const commandThumbnail = resolveTemplateThumbnail('ecommerce-operations-command', COMMERCE_BACKGROUND);

export const ECOMMERCE_COMMAND_TEMPLATE: DashboardTemplateDefinition = {
  id: 'ecommerce-operations-command',
  version: 1,
  name: '电商经营总览',
  description: '以销售额、目标完成度、费用率、品类和人员贡献为中心的电商经营复盘大屏。',
  industry: 'ecommerce',
  style: 'vibrant-commerce',
  form: 'fixed-screen',
  themeId: 'commerce-command-dark',
  canvas: {
    width: 1920,
    height: 1080,
    grid: 10,
    backgroundImage: COMMERCE_BACKGROUND,
    backgroundFit: 'cover',
    backgroundPosition: 'center',
    backgroundOverlay: 'rgba(2, 14, 25, 0.42)',
  },
  pages: [{ id: 'overview', name: '经营总览', order: 1 }],
  analysisSlots: [{ id: 'main', label: '电商经营分析表', required: true }],
  fieldRoles: [
    fieldRole({ id: 'date', label: '日期', role: 'dimension', expectedTypes: ['date', 'datetime'], aliases: ['统计日期', '下单日期'] }),
    fieldRole({ id: 'platform', label: '平台', role: 'dimension', expectedTypes: ['string'], aliases: ['销售平台', '渠道'] }),
    fieldRole({ id: 'store', label: '店铺', role: 'dimension', expectedTypes: ['string'], aliases: ['门店', '店铺名称'] }),
    fieldRole({ id: 'category', label: '品类', role: 'dimension', expectedTypes: ['string'], aliases: ['商品品类', '类目'] }),
    fieldRole({ id: 'owner', label: '负责人', role: 'dimension', expectedTypes: ['string'], aliases: ['人员', '负责人', '销售负责人'] }),
    fieldRole({ id: 'netSales', label: '净销售额', role: 'ratio-numerator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['成交金额', '净成交额'] }),
    fieldRole({ id: 'targetSales', label: '销售目标', role: 'ratio-denominator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['目标销售额'] }),
    fieldRole({ id: 'feeAmount', label: '费用额', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['费用', '经营费用'] }),
    fieldRole({ id: 'orders', label: '订单数', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['订单量'] }),
    fieldRole({ id: 'averageOrderValue', label: '客单价', role: 'measure', expectedTypes: ['number'], aggregation: 'AVG', aliases: ['平均订单金额'] }),
    fieldRole({ id: 'grossProfit', label: '毛利润', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['毛利额'] }),
  ],
  filterContexts: [
    { id: 'date', label: '日期', roleId: 'date', scope: 'global' },
    { id: 'platform', label: '平台', roleId: 'platform', scope: 'global' },
    { id: 'store', label: '店铺', roleId: 'store', scope: 'global' },
    { id: 'owner', label: '负责人', roleId: 'owner', scope: 'global' },
  ],
  assets: {
    thumbnail: commandThumbnail,
    canvasBackground: COMMERCE_BACKGROUND,
    entries: templateAssetEntries([commandThumbnail, COMMERCE_BACKGROUND]),
  },
  demoFixtureId: 'ecommerce-operations-command',
  components: [
    textBlueprint({
      id: 'title',
      pageId: 'overview',
      label: '电商经营总览',
      content: '电商经营总览',
      position: { x: 24, y: 0, sizeX: 30, sizeY: 4 },
    }),
    filterBlueprint({
      id: 'filter-date',
      pageId: 'overview',
      label: '日期',
      position: { x: 55, y: 1, sizeX: 13, sizeY: 3 },
      contextKey: 'date',
      fieldRoleId: 'date',
      filterType: 'dateRange',
      targetComponentIds: commandDataIds,
    }),
    filterBlueprint({
      id: 'filter-platform',
      pageId: 'overview',
      label: '平台',
      position: { x: 69, y: 1, sizeX: 8, sizeY: 3 },
      contextKey: 'platform',
      fieldRoleId: 'platform',
      targetComponentIds: commandDataIds,
    }),
    filterBlueprint({
      id: 'filter-store',
      pageId: 'overview',
      label: '店铺',
      position: { x: 78, y: 1, sizeX: 8, sizeY: 3 },
      contextKey: 'store',
      fieldRoleId: 'store',
      targetComponentIds: commandDataIds,
    }),
    filterBlueprint({
      id: 'filter-owner',
      pageId: 'overview',
      label: '负责人',
      position: { x: 87, y: 1, sizeX: 8, sizeY: 3 },
      contextKey: 'owner',
      fieldRoleId: 'owner',
      targetComponentIds: commandDataIds,
    }),
    ...commandDataComponents,
  ],
  fingerprint: 'ecommerce-operations-command-v1',
};

const REPORT_HEADER = {
  title: { x: 2, y: 1, sizeX: 42, sizeY: 5 },
  date: { x: 54, y: 2, sizeX: 16, sizeY: 3 },
  platform: { x: 71, y: 2, sizeX: 10, sizeY: 3 },
  store: { x: 82, y: 2, sizeX: 12, sizeY: 3 },
};

function reportHeader(input: {
  pageId: string;
  title: string;
  targetComponentIds: string[];
  productPage?: boolean;
}): TemplateComponentBlueprint[] {
  const positions = input.productPage
    ? {
        date: { x: 48, y: 2, sizeX: 14, sizeY: 3 },
        platform: { x: 63, y: 2, sizeX: 9, sizeY: 3 },
        store: { x: 73, y: 2, sizeX: 9, sizeY: 3 },
      }
    : REPORT_HEADER;
  const prefix = input.pageId;
  const components = [
    textBlueprint({
      id: `${prefix}-title`,
      pageId: input.pageId,
      label: input.title,
      content: input.title,
      position: REPORT_HEADER.title,
    }),
    filterBlueprint({
      id: `${prefix}-filter-date`,
      pageId: input.pageId,
      label: '日期',
      position: positions.date,
      contextKey: 'date',
      fieldRoleId: 'date',
      filterType: 'dateRange',
      targetComponentIds: input.targetComponentIds,
    }),
    filterBlueprint({
      id: `${prefix}-filter-platform`,
      pageId: input.pageId,
      label: '平台',
      position: positions.platform,
      contextKey: 'platform',
      fieldRoleId: 'platform',
      targetComponentIds: input.targetComponentIds,
    }),
    filterBlueprint({
      id: `${prefix}-filter-store`,
      pageId: input.pageId,
      label: '店铺',
      position: positions.store,
      contextKey: 'store',
      fieldRoleId: 'store',
      targetComponentIds: input.targetComponentIds,
    }),
  ];
  if (input.productPage) {
    components.push(filterBlueprint({
      id: `${prefix}-filter-category`,
      pageId: input.pageId,
      label: '品类',
      position: { x: 83, y: 2, sizeX: 11, sizeY: 3 },
      contextKey: 'category',
      fieldRoleId: 'category',
      targetComponentIds: input.targetComponentIds,
    }));
  }
  return components;
}

const reportOverviewData = [
  metricBlueprint({
    id: 'overview-metrics-primary',
    pageId: 'overview',
    label: '核心经营指标',
    position: { x: 2, y: 8, sizeX: 92, sizeY: 7 },
    measures: [
      valueMeasure('gmv', 'gmv', 'SUM', '成交金额'),
      valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
      valueMeasure('refundAmount', 'refundAmount', 'SUM', '退款金额'),
      ratioMeasure({ id: 'refundRate', numeratorRoleId: 'refundAmount', denominatorRoleId: 'gmv', displayName: '退款率' }),
      valueMeasure('orders', 'orders', 'SUM', '订单数'),
      valueMeasure('buyers', 'buyers', 'SUM', '买家数'),
    ],
  }),
  metricBlueprint({
    id: 'overview-metrics-secondary',
    pageId: 'overview',
    label: '效率与利润指标',
    position: { x: 2, y: 16, sizeX: 92, sizeY: 7 },
    measures: [
      valueMeasure('visitors', 'visitors', 'SUM', '访客数'),
      ratioMeasure({ id: 'conversionRate', numeratorRoleId: 'buyers', denominatorRoleId: 'visitors', displayName: '转化率' }),
      valueMeasure('averageOrderValue', 'averageOrderValue', 'AVG', '客单价'),
      valueMeasure('customerUnitPrice', 'customerUnitPrice', 'AVG', '件单价'),
      valueMeasure('grossProfit', 'grossProfit', 'SUM', '毛利润'),
      valueMeasure('netProfit', 'netProfit', 'SUM', '净利润'),
    ],
  }),
  chartBlueprint({
    id: 'overview-month-target',
    pageId: 'overview',
    label: '月度销售达成',
    position: { x: 2, y: 24, sizeX: 45, sizeY: 10 },
    chartType: 'gauge',
    dimensions: [],
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '本月销售'),
      valueMeasure('monthTargetSales', 'monthTargetSales', 'SUM', '月度目标'),
    ],
  }),
  chartBlueprint({
    id: 'overview-year-target',
    pageId: 'overview',
    label: '年度销售达成',
    position: { x: 49, y: 24, sizeX: 45, sizeY: 10 },
    chartType: 'gauge',
    dimensions: [],
    measures: [
      valueMeasure('gmv', 'gmv', 'SUM', '年度成交'),
      valueMeasure('yearTargetSales', 'yearTargetSales', 'SUM', '年度目标'),
    ],
  }),
  chartBlueprint({
    id: 'overview-twelve-month-trend',
    pageId: 'overview',
    label: '近十二月销售与目标',
    position: { x: 2, y: 35, sizeX: 92, sizeY: 18 },
    chartType: 'combo',
    dimensions: [{ fieldRoleId: 'date' }],
    measures: [
      valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
      valueMeasure('targetSales', 'targetSales', 'SUM', '销售目标'),
    ],
    lineMeasureIds: ['targetSales'],
  }),
];

function detailPageData(input: {
  pageId: 'platform-sales' | 'refund-analysis' | 'product-sales';
  trendLabel: string;
  compositionLabel: string;
  tableLabel: string;
  dimensionRoleId: 'platform' | 'category';
  measureRoleId: 'netSales' | 'refundAmount';
}): TemplateComponentBlueprint[] {
  const prefix = input.pageId;
  const trendMeasures = input.pageId === 'product-sales'
    ? [
        valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
        valueMeasure('orders', 'orders', 'SUM', '订单数'),
      ]
    : [valueMeasure(input.measureRoleId, input.measureRoleId, 'SUM', input.measureRoleId === 'netSales' ? '净销售额' : '退款金额')];
  const tableDimensions = input.pageId === 'product-sales'
    ? [{ fieldRoleId: 'product' }, { fieldRoleId: 'category' }]
    : [{ fieldRoleId: 'store' }, { fieldRoleId: 'platform' }];
  const tableMeasures = input.pageId === 'refund-analysis'
    ? [
        valueMeasure('refundAmount', 'refundAmount', 'SUM', '退款金额'),
        valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
        ratioMeasure({ id: 'refundRate', numeratorRoleId: 'refundAmount', denominatorRoleId: 'gmv', displayName: '退款率' }),
      ]
    : input.pageId === 'product-sales'
      ? [
          valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
          valueMeasure('orders', 'orders', 'SUM', '订单数'),
          valueMeasure('grossProfit', 'grossProfit', 'SUM', '毛利润'),
        ]
      : [
          valueMeasure('netSales', 'netSales', 'SUM', '净销售额'),
          valueMeasure('targetSales', 'targetSales', 'SUM', '销售目标'),
          ratioMeasure({ id: 'targetRate', numeratorRoleId: 'netSales', denominatorRoleId: 'targetSales', displayName: '目标达成率' }),
        ];
  return [
    chartBlueprint({
      id: `${prefix}-trend`,
      pageId: input.pageId,
      label: input.trendLabel,
      position: { x: 2, y: 8, sizeX: 92, sizeY: 24 },
      chartType: input.pageId === 'product-sales' ? 'combo' : 'line',
      dimensions: [{ fieldRoleId: 'date' }],
      measures: trendMeasures,
      lineMeasureIds: input.pageId === 'product-sales' ? ['orders'] : undefined,
    }),
    chartBlueprint({
      id: `${prefix}-composition`,
      pageId: input.pageId,
      label: input.compositionLabel,
      position: { x: 2, y: 33, sizeX: 31, sizeY: 20 },
      chartType: 'pie',
      dimensions: [{ fieldRoleId: input.dimensionRoleId }],
      measures: [valueMeasure(input.measureRoleId, input.measureRoleId, 'SUM', input.measureRoleId === 'netSales' ? '净销售额' : '退款金额')],
    }),
    chartBlueprint({
      id: `${prefix}-detail`,
      pageId: input.pageId,
      label: input.tableLabel,
      position: { x: 34, y: 33, sizeX: 60, sizeY: 20 },
      chartType: 'table',
      dimensions: tableDimensions,
      measures: tableMeasures,
    }),
  ];
}

const platformSalesData = detailPageData({
  pageId: 'platform-sales',
  trendLabel: '平台销售趋势',
  compositionLabel: '平台销售构成',
  tableLabel: '店铺达成明细',
  dimensionRoleId: 'platform',
  measureRoleId: 'netSales',
});
const refundAnalysisData = detailPageData({
  pageId: 'refund-analysis',
  trendLabel: '平台退款趋势',
  compositionLabel: '平台退款构成',
  tableLabel: '退款明细',
  dimensionRoleId: 'platform',
  measureRoleId: 'refundAmount',
});
const productSalesData = detailPageData({
  pageId: 'product-sales',
  trendLabel: '商品销售趋势',
  compositionLabel: '品类销售构成',
  tableLabel: '商品销售明细',
  dimensionRoleId: 'category',
  measureRoleId: 'netSales',
});

const reportPages = [
  { id: 'overview', name: '运营总览', order: 1 },
  { id: 'platform-sales', name: '平台销售', order: 2 },
  { id: 'refund-analysis', name: '退款分析', order: 3 },
  { id: 'product-sales', name: '商品销售', order: 4 },
] as const;
const reportThumbnail = resolveTemplateThumbnail('platform-operations-overview', LIGHT_HEADER);
const reportPageThumbnails = resolveTemplatePageThumbnails(
  'platform-operations-overview',
  reportPages.map((page) => page.id),
);

export const PLATFORM_OPERATIONS_TEMPLATE: DashboardTemplateDefinition = {
  id: 'platform-operations-overview',
  version: 1,
  name: '全平台运营总览',
  description: '覆盖运营总览、平台销售、退款分析和商品销售的四页清透经营报告。',
  industry: 'ecommerce',
  style: 'clear-operations',
  form: 'multi-page-report',
  themeId: 'platform-operations-light',
  canvas: {
    width: 1920,
    height: 1080,
    grid: 10,
    backgroundImage: LIGHT_HEADER,
    backgroundFit: 'fill',
    backgroundPosition: 'top center',
    backgroundImageHeight: 160,
  },
  pages: reportPages.map((page) => ({ ...page })),
  analysisSlots: [{ id: 'main', label: '平台经营分析表', required: true }],
  fieldRoles: [
    fieldRole({ id: 'date', label: '日期', role: 'dimension', expectedTypes: ['date', 'datetime'], aliases: ['统计日期', '下单日期'] }),
    fieldRole({ id: 'platform', label: '平台', role: 'dimension', expectedTypes: ['string'], aliases: ['销售平台', '渠道'] }),
    fieldRole({ id: 'store', label: '店铺', role: 'dimension', expectedTypes: ['string'], aliases: ['门店', '店铺名称'] }),
    fieldRole({ id: 'category', label: '品类', role: 'dimension', expectedTypes: ['string'], aliases: ['商品品类', '类目'] }),
    fieldRole({ id: 'product', label: '商品', role: 'dimension', expectedTypes: ['string'], aliases: ['SKU', '商品名称'] }),
    fieldRole({ id: 'gmv', label: '成交金额', role: 'ratio-denominator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['GMV', '销售额'] }),
    fieldRole({ id: 'netSales', label: '净销售额', role: 'ratio-numerator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['净成交额'] }),
    fieldRole({ id: 'refundAmount', label: '退款金额', role: 'ratio-numerator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['退款额'] }),
    fieldRole({ id: 'orders', label: '订单数', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['订单量'] }),
    fieldRole({ id: 'buyers', label: '买家数', role: 'ratio-numerator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['支付买家数'] }),
    fieldRole({ id: 'visitors', label: '访客数', role: 'ratio-denominator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['UV'] }),
    fieldRole({ id: 'averageOrderValue', label: '客单价', role: 'measure', expectedTypes: ['number'], aggregation: 'AVG', aliases: ['平均订单金额'] }),
    fieldRole({ id: 'customerUnitPrice', label: '件单价', role: 'measure', expectedTypes: ['number'], aggregation: 'AVG', aliases: ['平均件单价'] }),
    fieldRole({ id: 'grossProfit', label: '毛利润', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['毛利额'] }),
    fieldRole({ id: 'netProfit', label: '净利润', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['利润额'] }),
    fieldRole({ id: 'targetSales', label: '销售目标', role: 'ratio-denominator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['目标销售额'] }),
    fieldRole({ id: 'monthTargetSales', label: '月度销售目标', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['月目标'] }),
    fieldRole({ id: 'yearTargetSales', label: '年度销售目标', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['年目标'] }),
  ],
  filterContexts: [
    { id: 'date', label: '日期', roleId: 'date', scope: 'global' },
    { id: 'platform', label: '平台', roleId: 'platform', scope: 'global' },
    { id: 'store', label: '店铺', roleId: 'store', scope: 'global' },
    { id: 'category', label: '品类', roleId: 'category', scope: 'page', pageId: 'product-sales' },
  ],
  assets: {
    thumbnail: reportThumbnail,
    ...(Object.keys(reportPageThumbnails).length > 0 ? { pageThumbnails: reportPageThumbnails } : {}),
    pageHeaderBackground: LIGHT_HEADER,
    entries: templateAssetEntries([
      reportThumbnail,
      LIGHT_HEADER,
      ...Object.values(reportPageThumbnails),
    ]),
  },
  demoFixtureId: 'platform-operations-overview',
  components: [
    ...reportHeader({ pageId: 'overview', title: '运营总览', targetComponentIds: reportOverviewData.map((item) => item.id) }),
    ...reportOverviewData,
    ...reportHeader({ pageId: 'platform-sales', title: '平台销售', targetComponentIds: platformSalesData.map((item) => item.id) }),
    ...platformSalesData,
    ...reportHeader({ pageId: 'refund-analysis', title: '退款分析', targetComponentIds: refundAnalysisData.map((item) => item.id) }),
    ...refundAnalysisData,
    ...reportHeader({ pageId: 'product-sales', title: '商品销售', targetComponentIds: productSalesData.map((item) => item.id), productPage: true }),
    ...productSalesData,
  ],
  fingerprint: 'platform-operations-overview-v1',
};

export const ECOMMERCE_TEMPLATES = [
  PRODUCT_OPERATIONS_TEMPLATE,
  OMNICHANNEL_MONITOR_TEMPLATE,
  ECOMMERCE_COMMAND_TEMPLATE,
  PLATFORM_OPERATIONS_TEMPLATE,
] as const;
