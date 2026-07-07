import { IsObject, IsOptional } from 'class-validator';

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
}
