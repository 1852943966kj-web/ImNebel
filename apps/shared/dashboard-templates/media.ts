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
const MEDIA_BACKGROUND = '/dashboard-templates/backgrounds/media-command-dark.webp';
const PAGE_ID = 'overview';

function standardComponents(input: {
  title: string;
  dateRoleId: string;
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
      fieldRoleId: input.dateRoleId,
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

const contentData = {
  metrics: metricBlueprint({
    id: 'growth-metrics',
    pageId: PAGE_ID,
    label: '内容增长指标',
    position: STANDARD_SINGLE_PAGE_LAYOUT.metrics,
    measures: [
      valueMeasure('users', 'users', 'SUM', '用户数'),
      valueMeasure('views', 'views', 'SUM', '播放量'),
      valueMeasure('watchTime', 'watchTime', 'SUM', '观看时长'),
      ratioMeasure({
        id: 'engagementRate',
        numeratorRoleId: 'interactions',
        denominatorRoleId: 'views',
        displayName: '互动率',
      }),
    ],
  }),
  chartA: chartBlueprint({
    id: 'age-penetration',
    pageId: PAGE_ID,
    label: '年龄用户结构',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartA,
    chartType: 'bar',
    dimensions: [{ fieldRoleId: 'ageGroup' }],
    measures: [valueMeasure('users', 'users', 'SUM', '用户数')],
  }),
  chartB: chartBlueprint({
    id: 'duration-distribution',
    pageId: PAGE_ID,
    label: '观看时长结构',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartB,
    chartType: 'pie',
    dimensions: [{ fieldRoleId: 'durationBand' }],
    measures: [valueMeasure('users', 'users', 'SUM', '用户数')],
  }),
  chartC: chartBlueprint({
    id: 'usage-scenes',
    pageId: PAGE_ID,
    label: '使用场景',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartC,
    chartType: 'bar',
    dimensions: [{ fieldRoleId: 'scene' }],
    measures: [valueMeasure('users', 'users', 'SUM', '用户数')],
  }),
  chartD: chartBlueprint({
    id: 'content-preference',
    pageId: PAGE_ID,
    label: '内容偏好',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartD,
    chartType: 'horizontalBar',
    dimensions: [{ fieldRoleId: 'contentType' }],
    measures: [valueMeasure('views', 'views', 'SUM', '播放量')],
  }),
  table: chartBlueprint({
    id: 'content-detail',
    pageId: PAGE_ID,
    label: '内容明细',
    position: STANDARD_SINGLE_PAGE_LAYOUT.table,
    chartType: 'table',
    dimensions: [{ fieldRoleId: 'content' }, { fieldRoleId: 'platform' }],
    measures: [
      valueMeasure('views', 'views', 'SUM', '播放量'),
      valueMeasure('interactions', 'interactions', 'SUM', '互动量'),
      valueMeasure('watchTime', 'watchTime', 'SUM', '观看时长'),
    ],
  }),
};

const contentThumbnail = resolveTemplateThumbnail('content-growth-analysis', LIGHT_HEADER);

export const CONTENT_GROWTH_TEMPLATE: DashboardTemplateDefinition = {
  id: 'content-growth-analysis',
  version: 1,
  name: '内容增长分析',
  description: '分析用户、播放、观看时长、互动率与内容偏好的媒体增长看板。',
  industry: 'media',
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
  pages: [{ id: PAGE_ID, name: '增长分析', order: 1 }],
  analysisSlots: [{ id: 'main', label: '内容分析表', required: true }],
  fieldRoles: [
    fieldRole({ id: 'date', label: '日期', role: 'dimension', expectedTypes: ['date', 'datetime'], aliases: ['统计日期'] }),
    fieldRole({ id: 'platform', label: '媒体平台', role: 'dimension', expectedTypes: ['string'], aliases: ['平台', '媒体渠道'] }),
    fieldRole({ id: 'ageGroup', label: '年龄段', role: 'dimension', expectedTypes: ['string'], aliases: ['年龄'] }),
    fieldRole({ id: 'durationBand', label: '时长段', role: 'dimension', expectedTypes: ['string'], aliases: ['观看时长段'] }),
    fieldRole({ id: 'scene', label: '使用场景', role: 'dimension', expectedTypes: ['string'], aliases: ['场景'] }),
    fieldRole({ id: 'contentType', label: '内容类型', role: 'dimension', expectedTypes: ['string'], aliases: ['类型'] }),
    fieldRole({ id: 'content', label: '内容', role: 'dimension', expectedTypes: ['string'], aliases: ['内容标题', '作品'] }),
    fieldRole({ id: 'users', label: '用户数', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['用户'] }),
    fieldRole({ id: 'views', label: '播放量', role: 'ratio-denominator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['观看量'] }),
    fieldRole({ id: 'interactions', label: '互动量', role: 'ratio-numerator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['互动'] }),
    fieldRole({ id: 'watchTime', label: '观看时长', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['播放时长'] }),
  ],
  filterContexts: [
    { id: 'date', label: '日期', roleId: 'date', scope: 'global' },
    { id: 'platform', label: '媒体平台', roleId: 'platform', scope: 'global' },
  ],
  assets: {
    thumbnail: contentThumbnail,
    pageHeaderBackground: LIGHT_HEADER,
    entries: templateAssetEntries([contentThumbnail, LIGHT_HEADER]),
  },
  demoFixtureId: 'content-growth-analysis',
  components: standardComponents({
    title: '内容增长分析',
    dateRoleId: 'date',
    scopeRoleId: 'platform',
    scopeLabel: '媒体平台',
    ...contentData,
  }),
  fingerprint: 'content-growth-analysis-v1',
};

const mediaCommandData = {
  metrics: metricBlueprint({
    id: 'media-command-metrics',
    pageId: PAGE_ID,
    label: '传播核心指标',
    position: STANDARD_SINGLE_PAGE_LAYOUT.metrics,
    measures: [
      valueMeasure('views', 'views', 'SUM', '播放量'),
      valueMeasure('interactions', 'interactions', 'SUM', '互动量'),
      valueMeasure('followers', 'followers', 'SUM', '新增关注'),
      valueMeasure('conversions', 'conversions', 'SUM', '转化量'),
    ],
  }),
  chartA: chartBlueprint({
    id: 'realtime-trend',
    pageId: PAGE_ID,
    label: '实时传播趋势',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartA,
    chartType: 'line',
    dimensions: [{ fieldRoleId: 'datetime' }],
    measures: [
      valueMeasure('views', 'views', 'SUM', '播放量'),
      valueMeasure('interactions', 'interactions', 'SUM', '互动量'),
    ],
  }),
  chartB: chartBlueprint({
    id: 'content-ranking',
    pageId: PAGE_ID,
    label: '内容传播排行',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartB,
    chartType: 'horizontalBar',
    dimensions: [{ fieldRoleId: 'content' }],
    measures: [valueMeasure('views', 'views', 'SUM', '播放量')],
  }),
  chartC: chartBlueprint({
    id: 'channel-composition',
    pageId: PAGE_ID,
    label: '渠道传播构成',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartC,
    chartType: 'pie',
    dimensions: [{ fieldRoleId: 'channel' }],
    measures: [valueMeasure('views', 'views', 'SUM', '播放量')],
  }),
  chartD: chartBlueprint({
    id: 'conversion-progress',
    pageId: PAGE_ID,
    label: '转化目标进度',
    position: STANDARD_SINGLE_PAGE_LAYOUT.chartD,
    chartType: 'gauge',
    dimensions: [],
    measures: [
      valueMeasure('conversions', 'conversions', 'SUM', '当前转化'),
      valueMeasure('targetConversions', 'targetConversions', 'SUM', '目标转化'),
    ],
  }),
  table: chartBlueprint({
    id: 'distribution-detail',
    pageId: PAGE_ID,
    label: '传播明细',
    position: STANDARD_SINGLE_PAGE_LAYOUT.table,
    chartType: 'table',
    dimensions: [{ fieldRoleId: 'content' }, { fieldRoleId: 'channel' }],
    measures: [
      valueMeasure('views', 'views', 'SUM', '播放量'),
      valueMeasure('interactions', 'interactions', 'SUM', '互动量'),
      valueMeasure('conversions', 'conversions', 'SUM', '转化量'),
    ],
  }),
};

const mediaCommandThumbnail = resolveTemplateThumbnail('media-command-center', MEDIA_BACKGROUND);

export const MEDIA_COMMAND_TEMPLATE: DashboardTemplateDefinition = {
  id: 'media-command-center',
  version: 1,
  name: '实时传播指挥舱',
  description: '监控播放、互动、关注、转化与渠道传播态势的媒体指挥大屏。',
  industry: 'media',
  style: 'immersive-dark',
  form: 'fixed-screen',
  themeId: 'smart-data',
  canvas: {
    width: 1920,
    height: 1080,
    grid: 10,
    backgroundImage: MEDIA_BACKGROUND,
    backgroundFit: 'cover',
    backgroundPosition: 'center',
    backgroundOverlay: 'rgba(2, 14, 25, 0.36)',
  },
  pages: [{ id: PAGE_ID, name: '传播指挥', order: 1 }],
  analysisSlots: [{ id: 'main', label: '传播分析表', required: true }],
  fieldRoles: [
    fieldRole({ id: 'datetime', label: '时间', role: 'dimension', expectedTypes: ['datetime', 'date'], aliases: ['日期时间', '发布时间'] }),
    fieldRole({ id: 'channel', label: '传播渠道', role: 'dimension', expectedTypes: ['string'], aliases: ['渠道', '媒体平台'] }),
    fieldRole({ id: 'content', label: '内容', role: 'dimension', expectedTypes: ['string'], aliases: ['内容标题', '作品'] }),
    fieldRole({ id: 'views', label: '播放量', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['观看量'] }),
    fieldRole({ id: 'interactions', label: '互动量', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['互动'] }),
    fieldRole({ id: 'followers', label: '新增关注', role: 'measure', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['关注数'] }),
    fieldRole({ id: 'conversions', label: '转化量', role: 'ratio-numerator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['转化数'] }),
    fieldRole({ id: 'targetConversions', label: '目标转化量', role: 'ratio-denominator', expectedTypes: ['number'], aggregation: 'SUM', aliases: ['转化目标'] }),
  ],
  filterContexts: [
    { id: 'date', label: '日期', roleId: 'datetime', scope: 'global' },
    { id: 'channel', label: '传播渠道', roleId: 'channel', scope: 'global' },
  ],
  assets: {
    thumbnail: mediaCommandThumbnail,
    canvasBackground: MEDIA_BACKGROUND,
    entries: templateAssetEntries([mediaCommandThumbnail, MEDIA_BACKGROUND]),
  },
  demoFixtureId: 'media-command-center',
  components: standardComponents({
    title: '实时传播指挥舱',
    dateRoleId: 'datetime',
    scopeRoleId: 'channel',
    scopeLabel: '传播渠道',
    ...mediaCommandData,
  }),
  fingerprint: 'media-command-center-v1',
};

export const MEDIA_TEMPLATES = [
  CONTENT_GROWTH_TEMPLATE,
  MEDIA_COMMAND_TEMPLATE,
] as const;
