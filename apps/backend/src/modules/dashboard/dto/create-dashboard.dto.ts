import { Type } from 'class-transformer';
import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class CreateDashboardDto {
  @IsString()
  dashboardCode!: string;

  @IsString()
  dashboardName!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  coverImageUrl?: string;

  @IsOptional()
  @IsString()
  datasetId?: string;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  allowExport?: boolean;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  allowDetailView?: boolean;
}
