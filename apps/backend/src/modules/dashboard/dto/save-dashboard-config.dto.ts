import { IsArray, IsObject, IsOptional, IsString } from 'class-validator';

export class SaveDashboardConfigDto {
  @IsOptional()
  @IsString()
  dashboardName?: string;

  @IsOptional()
  @IsObject()
  canvasStyle?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  pages?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsString()
  currentPageId?: string;

  @IsOptional()
  @IsArray()
  layout?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsArray()
  components?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsArray()
  filters?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsArray()
  interactions?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsArray()
  drilldowns?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsObject()
  templateOrigin?: Record<string, unknown>;
}
