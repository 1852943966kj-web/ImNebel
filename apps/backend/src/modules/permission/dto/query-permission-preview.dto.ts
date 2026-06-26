import { IsOptional, IsString } from 'class-validator';

export class QueryPermissionPreviewDto {
  @IsString()
  userId!: string;

  @IsOptional()
  @IsString()
  dashboardId?: string;

  @IsOptional()
  @IsString()
  datasetId?: string;
}