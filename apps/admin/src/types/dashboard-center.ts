export interface DashboardSummary {
  dashboardId: string;
  dashboardCode: string;
  dashboardName: string;
  description: string | null;
  datasetId: string | null;
  datasetName?: string;
  status: string;
  currentVersionNo: number;
  allowExport: boolean;
  allowDetailView: boolean;
  createdAt: string;
}

export interface DashboardDetail extends DashboardSummary {}

import type {
  ChartDataResult,
  ChartSpec,
  DashboardChartOverrides,
  DashboardChartSourceRef,
  DashboardVisualOverrides,
  DashboardTemplateOrigin,
  DashboardRevisionContext,
  DashboardRevisionResponse,
  DashboardPublishSummary,
  DashboardFilterOptionSource,
  DashboardFilterTargetMapping,
  QueryPlan,
} from '@sanqingqi/schemas';
import type { DashboardRefreshReason } from '@shared/dashboardRuntime';
import type { MetricCardItem, MetricCardLayout } from '@shared/metricCard';

export type { DashboardPublishSummary };

export type DashboardLayoutMode = 'commandScreen' | 'business';

export interface DashboardLayoutVisualState {
  themeId: string;
  themeVersion: number;
  backgroundColor: string;
  backgroundImage: string | null;
  backgroundFit?: 'cover' | 'contain' | 'fill';
  backgroundPosition?: string;
  backgroundImageHeight?: number | null;
  backgroundOverlay?: string | null;
  dashboardVisualOverrides?: DashboardVisualOverrides;
}

export type DashboardLayoutVisualStates = Partial<
  Record<DashboardLayoutMode, DashboardLayoutVisualState>
>;

// ============================================================
// Editor Component System (DataEase-style)
// ============================================================

export interface CanvasStyle {
  width: number;
  height: number;
  scale: number;
  layoutMode?: DashboardLayoutMode;
  backgroundColor: string;
  backgroundImage: string | null;
  backgroundFit?: 'cover' | 'contain' | 'fill';
  backgroundPosition?: string;
  backgroundImageHeight?: number | null;
  backgroundOverlay?: string | null;
  grid: number;
  themeId?: string;
  themeVersion?: number;
  dashboardVisualOverrides?: DashboardVisualOverrides;
  layoutVisualStates?: DashboardLayoutVisualStates;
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

export interface DashboardPage {
  id: string;
  name: string;
  order: number;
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
  componentCode?: string;
  componentType?: string;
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
  pageId?: string;
  previewOnly?: boolean;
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
  previewData?: ChartDataResult | null;
  previewPending?: boolean;
  filterConfig?: FilterComponentConfig;
  richTextConfig?: RichTextConfig;
  pictureConfig?: PictureConfig;
}

export type ChartFieldConfig = string | {
  field: string;
  displayName?: string;
  aggregation?: string;
  metricKind?: 'value' | 'ratio';
  numeratorField?: string;
  denominatorField?: string;
  numeratorAggregation?: string;
  denominatorAggregation?: string;
  ratioMultiplier?: number;
  color?: string;
  colorOpacity?: number;
  unit?: string;
  unitSuffix?: string;
  decimalPlaces?: number;
};

export interface ChartViewConfig {
  datasetId: string;
  sourceTableName?: string;
  chartType: string;
  title: string;
  xField: string[];
  yFields: ChartFieldConfig[];
  barMeasures?: ChartFieldConfig[];
  lineMeasures?: ChartFieldConfig[];
  tableFields?: string[];
  legendField: string;
  aggregation: 'SUM' | 'COUNT' | 'AVG' | 'MAX' | 'MIN';
  filters: Array<{ field: string; operator: string; value: unknown }>;
  customStyle: Record<string, unknown>;
  chartSpec?: ChartSpec;
  queryPlan?: QueryPlan;
  sourceRef?: DashboardChartSourceRef;
  chartSpecSnapshot?: ChartSpec;
  queryPlanSnapshot?: QueryPlan;
  dashboardOverrides?: DashboardChartOverrides;
  sourceRevision?: string;
  sourceFingerprint?: string;
  sourceDisplayName?: string;
  chartAssetId?: string;
  fieldsLockedInDashboard?: boolean;
  dashboardVisualOverrides?: DashboardVisualOverrides;
  metricItems?: MetricCardItem[];
  metricCardLayout?: MetricCardLayout;
  showGridLines?: boolean;
  softenAxisLines?: boolean;
  roundedBars?: boolean;
  sortDirection?: 'asc' | 'desc';
  sortField?: string;
  showLabel?: boolean;
  showXAxisLabels?: boolean;
  valueUnit?: string;
  decimalPlaces?: number;
  valuePrefix?: string;
  valueSuffix?: string;
  subtitle?: string;
  analysisTableId?: string | null;
  analysisStepId?: string | null;
  inputNodeId?: string | null;
  chartInputNodeId?: string | null;
  yAggregations?: Record<string, string>;
  lineSmooth?: boolean;
  maxValue?: number | null;
  labelPosition?: string;
  gaugeDisplayMode?: 'value' | 'percent' | 'both';
  gaugePercentLabel?: string;
  xAxisName?: string;
  leftYAxisName?: string;
  rightYAxisName?: string;
  barGap?: string;
  barCategoryGap?: string;
  availableFilterFields?: string[];
  clickLinkage?: {
    enabled: boolean;
    sourceField?: string;
    mode: 'single';
    targets: Array<{ componentId: string; targetField: string }>;
    autoGenerated?: boolean;
    autoDiscovery?: {
      sourceField: string;
      sourceKey: string;
      targets: Array<{ componentId: string; targetField: string }>;
      candidates: Array<{
        componentId: string;
        title: string;
        sourceKey: string;
        targetField: string;
        status: 'ready' | 'skipped';
        reason?: string;
      }>;
    };
  };
  drilldown?: {
    enabled: boolean;
    levels: Array<{
      field: string;
      label: string;
      granularity?: 'none' | 'year' | 'quarter' | 'month' | 'day';
    }>;
  };
}

export interface FilterComponentConfig {
  filterType: 'dateRange' | 'select' | 'input' | 'checkbox';
  optionSource?: DashboardFilterOptionSource;
  datasetId: string;
  field: string;
  title: string;
  defaultValue: unknown;
  contextKey?: string;
  options: Array<{ label: string; value: unknown }>;
  fieldMapping?: Record<string, string>;
  targetMappings?: DashboardFilterTargetMapping[];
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
  pages?: DashboardPage[];
  currentPageId?: string;
  components: EditorComponent[];
  filters: Array<Record<string, unknown>>;
  interactions: Array<Record<string, unknown>>;
  drilldowns: Array<Record<string, unknown>>;
  templateOrigin?: DashboardTemplateOrigin;
}

export interface DashboardRevisionRawResponse {
  status: 200 | 304;
  etag?: string;
  data?: DashboardRevisionResponse | null;
}

export interface DashboardComponentFragment {
  componentId: string;
  definition: Partial<ChartViewConfig> & Record<string, unknown>;
  issue?: unknown;
  revision?: DashboardRevisionContext['components'][number];
}

export interface DashboardConfigSaveResult {
  configRevision: string;
  journalRevision: string;
}

export interface DashboardPublishResult {
  dashboardId: string;
  status: string;
  publishedAt: string;
  publishRevision: string;
}

export type DashboardCreateResult = {
  dashboardId: string;
};

export type DashboardVersionCheckpoint = {
  versionId: string;
  versionNo: number;
  snapshotVersionId: string;
  snapshotVersionNo: number;
};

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
  datasetId: string | null;
  filters: Record<string, unknown>;
  components: Array<{
    componentCode: string;
    componentType: string;
    title: string;
    rows?: Array<Record<string, unknown>>;
    total?: number;
    series: Array<{ name: string; data: number[] }>;
    categories: string[];
  }>;
}

export interface DashboardPreviewPayload {
  filters?: Record<string, unknown>;
  interactionFilters?: Record<string, unknown>;
  drillStates?: Record<string, unknown>;
  componentIds?: string[];
  refreshReason?: DashboardRefreshReason;
}

export interface DashboardFilterOptionsPayload {
  filterComponent?: EditorComponent;
  targetComponents?: EditorComponent[];
}

export interface DashboardFilterOptionsResponse {
  source: DashboardFilterOptionSource;
  field: string;
  options: Array<{ label: string; value: unknown }>;
  truncated: boolean;
  totalKnown: number | null;
}

export interface DashboardForm {
  dashboardCode: string;
  dashboardName: string;
  description?: string;
  datasetId?: string | null;
  allowExport?: boolean;
  allowDetailView?: boolean;
}

export interface DashboardUpdateForm extends Partial<DashboardForm> {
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
  status?: string;
  roleIds: string[];
  deptIds: string[];
  userIds: string[];
}
