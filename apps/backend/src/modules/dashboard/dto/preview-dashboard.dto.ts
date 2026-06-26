import { IsObject, IsOptional } from 'class-validator';

export class PreviewDashboardDto {
  @IsOptional()
  @IsObject()
  filters?: Record<string, unknown>;
}
