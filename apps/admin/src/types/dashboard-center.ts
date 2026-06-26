export interface DashboardSummary {
  dashboardId: string;
  dashboardCode: string;
  dashboardName: string;
  description: string | null;
  datasetId: string;
  datasetName?: string;
  status: string;
  currentVersionNo: number;
  allowExport: boolean;
  allowDetailView: boolean;
  createdAt: string;
}

export interface DashboardDetail extends DashboardSummary {}

// ============================================================
// Editor Component System (DataEase-style)
// ============================================================

export interface CanvasStyle {
  width: number;
  height: number;
  scale: number;
  backgroundColor: string;
  backgroundImage: string | null;
  grid: number;
}

export interface GridPosition {
  x: number;
  y: number;
  sizeX: number;
  sizeY: number;
}

export interface ComponentStyle {
  width: number;
  height: number;
  rotate: number;
  opacity: number;
  borderRadius: number;
  borderWidth: number;
  borderStyle: string;
  borderColor: string;
  backgroundColor: string;
  backgroundImage: string | null;
  boxShadow: string;
  fontSize: number;
  color: string;
  fontWeight: string;
  textAlign: string;
}

export interface ComponentAttr {
  animations: unknown[];
  canvasId: string;
  events: {
    checked: boolean;
    type: string;
    jump: { value: string; type: string };
    download: { value: boolean };
    share: { value: boolean };
    fullScreen: { value: boolean };
  };
  isLock: boolean;
  isShow: boolean;
  linkage: {
    duration: number;
    data: Array<{ id: string; label: string; event: string; style: Array<{ key: string; value: string }> }>;
  };
}

export interface EditorComponent {
  id: string;
  component: string;
  innerType: string;
  label: string;
  name: string;
  propValue: unknown;
  icon: string;
  x: number;
  y: number;
  sizeX: number;
  sizeY: number;
  style: ComponentStyle;
  commonBackground: {
    backgroundColorSelect: boolean;
    backgroundColor: string;
    backgroundImageEnable: boolean;
    backgroundImage: string | null;
    borderRadius: number;
  };
  attr: ComponentAttr;
  viewConfig?: ChartViewConfig;
  filterConfig?: FilterComponentConfig;
  richTextConfig?: RichTextConfig;
  pictureConfig?: PictureConfig;
}

export interface ChartViewConfig {
  datasetId: string;
  sourceTableName?: string;
  chartType: string;
  title: string;
  xField: string[];
  yFields: string[];
  legendField: string;
  aggregation: 'SUM' | 'COUNT' | 'AVG' | 'MAX' | 'MIN';
  filters: Array<{ field: string; operator: string; value: unknown }>;
  customStyle: Record<string, unknown>;
  sortDirection?: 'asc' | 'desc';
  sortField?: string;
  showLabel?: boolean;
  valueUnit?: string;
  decimalPlaces?: number;
  valuePrefix?: string;
  valueSuffix?: string;
  subtitle?: string;
}

export interface FilterComponentConfig {
  filterType: 'dateRange' | 'select' | 'input' | 'checkbox';
  datasetId: string;
  field: string;
  title: string;
  defaultValue: unknown;
  options: Array<{ label: string; value: unknown }>;
  fieldMapping?: Record<string, string>;
  linkageTargets: string[];
}

export interface RichTextConfig {
  content: string;
  dynamicFields: string[];
}

export interface PictureConfig {
  src: string;
  fit: 'contain' | 'cover' | 'fill' | 'none';
  hyperlink: string;
  hyperlinkTarget: '_blank' | '_self';
}

export interface ComponentRegistryItem {
  id: number;
  component: string;
  innerType: string;
  label: string;
  icon: string;
  category: 'chart' | 'text' | 'picture' | 'filter' | 'container' | 'decoration';
  chartType?: string;
  defaultStyle: Partial<ComponentStyle>;
  defaultGrid: GridPosition;
}

export interface DashboardConfig {
  canvasStyle: CanvasStyle;
  components: EditorComponent[];
  filters: Array<Record<string, unknown>>;
  interactions: Array<Record<string, unknown>>;
  drilldowns: Array<Record<string, unknown>>;
}

export interface DashboardVersion {
  id: string;
  dashboardId: string;
  versionNo: number;
  versionNote: string | null;
  configJson: DashboardConfig;
  isCurrent: boolean;
  createdAt: string;
}

export interface DashboardPreviewResponse {
  dashboardId: string;
  datasetId: string;
  filters: Record<string, unknown>;
  components: Array<{
    componentCode: string;
    componentType: string;
    title: string;
    series: Array<{ name: string; data: number[] }>;
    categories: string[];
  }>;
}

export interface DashboardForm {
  dashboardCode: string;
  dashboardName: string;
  description?: string;
  datasetId: string;
  allowExport: boolean;
  allowDetailView: boolean;
}

export interface DashboardUpdateForm extends DashboardForm {
  status?: string;
}

export interface PublishOption {
  id: string;
  code: string;
  name: string;
}

export interface PublishSubjectOption {
  id: string;
  code: string;
  name: string;
  description?: string | null;
}

export interface PublishConfig {
  dashboardId: string;
  catalogId: string;
  categoryId: string;
  isHomeRecommend: boolean;
  sortWeight: number;
  allowExport: boolean;
  inheritDataRule: boolean;
  allowCrossDept: boolean;
  status: string;
  roleIds: string[];
  deptIds: string[];
  userIds: string[];
}

export interface PublishConfigPayload {
  catalogId: string;
  categoryId: string;
  isHomeRecommend: boolean;
  sortWeight: number;
  allowExport: boolean;
  inheritDataRule: boolean;
  allowCrossDept: boolean;
  status: string;
  roleIds: string[];
  deptIds: string[];
  userIds: string[];
}
