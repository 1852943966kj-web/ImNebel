import type { ComponentRegistryItem, EditorComponent, ComponentStyle, ComponentAttr } from '@/types/dashboard-center';
import { generateId } from '@/stores/utils';

// ============================================================
// 默认样式 & 属性
// ============================================================
const DEFAULT_STYLE: ComponentStyle = {
  width: 400,
  height: 300,
  rotate: 0,
  opacity: 1,
  borderRadius: 8,
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: '#e5edf6',
  backgroundColor: '#ffffff',
  backgroundImage: null,
  boxShadow: '0 10px 26px rgba(15, 23, 42, 0.08)',
  fontSize: 14,
  color: '#262626',
  fontWeight: 'normal',
  textAlign: 'left',
};

export const DEFAULT_ATTR: ComponentAttr = {
  animations: [],
  canvasId: 'canvas-main',
  events: {
    checked: false,
    type: 'jump',
    jump: { value: 'https://', type: '_blank' },
    download: { value: true },
    share: { value: true },
    fullScreen: { value: true },
  },
  isLock: false,
  isShow: true,
  linkage: {
    duration: 0,
    data: [],
  },
};

// ============================================================
// 组件注册表
// ============================================================
export const COMPONENT_REGISTRY: Record<string, ComponentRegistryItem> = {
  'chart-bar': {
    id: 100000001,
    component: 'UserView',
    innerType: 'chart',
    label: '柱状图',
    icon: 'BarChartOutlined',
    category: 'chart',
    chartType: 'bar',
    defaultStyle: { ...DEFAULT_STYLE, width: 500, height: 350 },
    defaultGrid: { x: 2, y: 2, sizeX: 36, sizeY: 18 },
  },
  'chart-line': {
    id: 100000011,
    component: 'UserView',
    innerType: 'chart',
    label: '折线图',
    icon: 'LineChartOutlined',
    category: 'chart',
    chartType: 'line',
    defaultStyle: { ...DEFAULT_STYLE, width: 500, height: 350 },
    defaultGrid: { x: 2, y: 2, sizeX: 36, sizeY: 18 },
  },
  'chart-area': {
    id: 100000020,
    component: 'UserView',
    innerType: 'chart',
    label: '面积趋势图',
    icon: 'LineChartOutlined',
    category: 'chart',
    chartType: 'area',
    defaultStyle: { ...DEFAULT_STYLE, width: 500, height: 350 },
    defaultGrid: { x: 2, y: 2, sizeX: 36, sizeY: 18 },
  },
  'chart-pie': {
    id: 100000012,
    component: 'UserView',
    innerType: 'chart',
    label: '饼图',
    icon: 'PieChartOutlined',
    category: 'chart',
    chartType: 'pie',
    defaultStyle: { ...DEFAULT_STYLE, width: 400, height: 350 },
    defaultGrid: { x: 2, y: 2, sizeX: 28, sizeY: 18 },
  },
  'chart-funnel': {
    id: 100000021,
    component: 'UserView',
    innerType: 'chart',
    label: '漏斗图',
    icon: 'BarChartOutlined',
    category: 'chart',
    chartType: 'funnel',
    defaultStyle: { ...DEFAULT_STYLE, width: 420, height: 350 },
    defaultGrid: { x: 2, y: 2, sizeX: 30, sizeY: 18 },
  },
  'chart-scatter': {
    id: 100000013,
    component: 'UserView',
    innerType: 'chart',
    label: '散点图',
    icon: 'DotChartOutlined',
    category: 'chart',
    chartType: 'scatter',
    defaultStyle: { ...DEFAULT_STYLE, width: 500, height: 350 },
    defaultGrid: { x: 2, y: 2, sizeX: 36, sizeY: 18 },
  },
  'chart-bubble': {
    id: 100000022,
    component: 'UserView',
    innerType: 'chart',
    label: '气泡图',
    icon: 'DotChartOutlined',
    category: 'chart',
    chartType: 'bubble',
    defaultStyle: { ...DEFAULT_STYLE, width: 500, height: 350 },
    defaultGrid: { x: 2, y: 2, sizeX: 36, sizeY: 18 },
  },
  text: {
    id: 100000002,
    component: 'RichText',
    innerType: 'text',
    label: '文本',
    icon: 'FontSizeOutlined',
    category: 'text',
    defaultStyle: { ...DEFAULT_STYLE, width: 400, height: 120 },
    defaultGrid: { x: 2, y: 2, sizeX: 24, sizeY: 8 },
  },
  picture: {
    id: 100000003,
    component: 'Picture',
    innerType: 'picture',
    label: '图片',
    icon: 'PictureOutlined',
    category: 'picture',
    defaultStyle: { ...DEFAULT_STYLE, width: 400, height: 250 },
    defaultGrid: { x: 2, y: 2, sizeX: 24, sizeY: 14 },
  },
  filter: {
    id: 100000004,
    component: 'FilterComponent',
    innerType: 'filter',
    label: '筛选器',
    icon: 'FilterOutlined',
    category: 'filter',
    defaultStyle: { ...DEFAULT_STYLE, width: 300, height: 60 },
    defaultGrid: { x: 2, y: 1, sizeX: 20, sizeY: 4 },
  },
  group: {
    id: 100000005,
    component: 'Group',
    innerType: 'group',
    label: '容器',
    icon: 'GroupOutlined',
    category: 'container',
    defaultStyle: { ...DEFAULT_STYLE, width: 600, height: 400, borderStyle: 'dashed' },
    defaultGrid: { x: 2, y: 2, sizeX: 40, sizeY: 22 },
  },
    'chart-metricCard': {
    id: 100000014,
    component: 'UserView',
    innerType: 'metricCard',
    label: '指标卡',
    icon: 'NumberOutlined',
    category: 'chart',
    chartType: 'metricCard',
    defaultStyle: { ...DEFAULT_STYLE, width: 300, height: 160 },
    defaultGrid: { x: 2, y: 2, sizeX: 18, sizeY: 10 },
  },
  'chart-horizontalBar': {
    id: 100000015,
    component: 'UserView',
    innerType: 'chart',
    label: '条形图',
    icon: 'BarChartOutlined',
    category: 'chart',
    chartType: 'horizontalBar',
    defaultStyle: { ...DEFAULT_STYLE, width: 500, height: 350 },
    defaultGrid: { x: 2, y: 2, sizeX: 36, sizeY: 18 },
  },
  'chart-combo': {
    id: 100000016,
    component: 'UserView',
    innerType: 'chart',
    label: '柱折线组合图',
    icon: 'LineChartOutlined',
    category: 'chart',
    chartType: 'combo',
    defaultStyle: { ...DEFAULT_STYLE, width: 500, height: 350 },
    defaultGrid: { x: 2, y: 2, sizeX: 36, sizeY: 18 },
  },
  'chart-miniTrend': {
    id: 100000023,
    component: 'UserView',
    innerType: 'chart',
    label: '迷你趋势图',
    icon: 'LineChartOutlined',
    category: 'chart',
    chartType: 'miniTrend',
    defaultStyle: { ...DEFAULT_STYLE, width: 320, height: 180 },
    defaultGrid: { x: 2, y: 2, sizeX: 22, sizeY: 10 },
  },
  'chart-gauge': {
    id: 100000017,
    component: 'UserView',
    innerType: 'chart',
    label: '进度环',
    icon: 'DashboardOutlined',
    category: 'chart',
    chartType: 'gauge',
    defaultStyle: { ...DEFAULT_STYLE, width: 400, height: 300 },
    defaultGrid: { x: 2, y: 2, sizeX: 28, sizeY: 16 },
  },
  'chart-gaugeFull': {
    id: 100000018,
    component: 'UserView',
    innerType: 'chart',
    label: '刻度盘仪表',
    icon: 'DashboardOutlined',
    category: 'chart',
    chartType: 'gaugeFull',
    defaultStyle: { ...DEFAULT_STYLE, width: 400, height: 300 },
    defaultGrid: { x: 2, y: 2, sizeX: 28, sizeY: 16 },
  },
  'chart-table': {
    id: 100000019,
    component: 'UserView',
    innerType: 'chart',
    label: '表格',
    icon: 'TableOutlined',
    category: 'chart',
    chartType: 'table',
    defaultStyle: { ...DEFAULT_STYLE, width: 600, height: 400 },
    defaultGrid: { x: 2, y: 2, sizeX: 42, sizeY: 22 },
  },
  decoration: {
    id: 100000006,
    component: 'Decoration',
    innerType: 'decoration',
    label: '装饰框',
    icon: 'BorderOutlined',
    category: 'decoration',
    defaultStyle: { ...DEFAULT_STYLE, width: 300, height: 200, backgroundColor: 'transparent', borderStyle: 'dashed', borderColor: '#d9d9d9' },
    defaultGrid: { x: 2, y: 2, sizeX: 20, sizeY: 12 },
  },
};

/** 获取所有注册组件列表（含 registry key） */
export function getComponentList(): ComponentRegistryItem[] {
  return Object.values(COMPONENT_REGISTRY);
}

/** 返回带 registryKey 的列表，供编辑器面板使用 */
export function getComponentListWithKey(): Array<ComponentRegistryItem & { registryKey: string }> {
  return Object.entries(COMPONENT_REGISTRY).map(([key, item]) => ({
    ...item,
    registryKey: key,
  }));
}

/** 根据 registryKey 或 innerType 创建新组件实例 */
export function createComponent(keyOrInnerType: string): EditorComponent | null {
  var registry = COMPONENT_REGISTRY[keyOrInnerType];
  if (!registry) return null;

  const g = registry.defaultGrid;
  const s = { ...DEFAULT_STYLE, ...registry.defaultStyle };

  const base: EditorComponent = {
    id: generateId(),
    component: registry.component,
    innerType: registry.innerType,
    label: registry.label,
    name: registry.label,
    propValue: '',
    icon: registry.icon,
    x: g.x,
    y: g.y,
    sizeX: g.sizeX,
    sizeY: g.sizeY,
    style: s,
    commonBackground: {
      backgroundColorSelect: true,
      backgroundColor: s.backgroundColor,
      backgroundImageEnable: false,
      backgroundImage: null,
      borderRadius: s.borderRadius,
    },
    attr: { ...DEFAULT_ATTR },
  };

  // 各类型的专属默认值
  if (registry.innerType === 'chart' || ((registry as any).chartType && (registry as any).chartType !== 'metricCard')) {
    base.viewConfig = {
      datasetId: '',
      analysisTableId: null as string | null,
      analysisStepId: null as string | null,
      chartType: (registry as any).chartType || 'bar',
      title: registry.label || '图表',
      xField: [],
      yFields: [],
      legendField: '',
      aggregation: 'SUM',
      filters: [],
      customStyle: {},
    };
  }
  if (registry.innerType === 'metricCard') {
    base.viewConfig = {
      datasetId: '',
      chartType: 'metricCard',
      title: registry.label || '指标卡',
      xField: [],
      yFields: [],
      legendField: '',
      aggregation: 'SUM',
      filters: [],
      customStyle: {},
      valueUnit: 'none',
      decimalPlaces: 0,
      valuePrefix: '',
      valueSuffix: '',
      subtitle: '',
    };
  }
  if (registry.innerType === 'text') {
    base.richTextConfig = { content: '<p>请输入文本内容</p>', dynamicFields: [] };
  }
  if (registry.innerType === 'picture') {
    base.pictureConfig = { src: '', fit: 'cover', hyperlink: '', hyperlinkTarget: '_blank' };
  }
  if (registry.innerType === 'filter') {
    base.filterConfig = {
      filterType: 'select',
      datasetId: '',
      field: '',
      title: '筛选器',
      defaultValue: '',
      options: [],
      optionSource: { mode: 'static', options: [] },
      targetMappings: [],
      linkageTargets: [],
    };
  }

  return base;
}
