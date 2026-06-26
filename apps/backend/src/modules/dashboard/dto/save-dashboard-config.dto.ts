import { IsArray, IsOptional } from 'class-validator';

export class SaveDashboardConfigDto {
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
}
