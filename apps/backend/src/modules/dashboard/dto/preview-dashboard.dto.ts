import { IsArray, IsObject, IsOptional, IsString } from 'class-validator';

export type DashboardPreviewRefreshReason =
  | 'initialLoad'
  | 'filterChange'
  | 'clickLinkage'
  | 'drilldown'
  | 'dataRevision'
  | 'sourceRevision';

export class PreviewDashboardDto {
  @IsOptional()
  @IsObject()
  filters?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  interactionFilters?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  drillStates?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  componentIds?: string[];

  @IsOptional()
  @IsString()
  refreshReason?: DashboardPreviewRefreshReason;

  @IsOptional()
  @IsObject()
  filterComponent?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  @IsObject({ each: true })
  targetComponents?: Array<Record<string, unknown>>;
}
