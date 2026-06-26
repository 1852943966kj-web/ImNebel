import { IsObject, IsOptional, IsString } from 'class-validator';

export class UpdateDataSourceDto {
  @IsOptional()
  @IsString()
  sourceName?: string;

  @IsOptional()
  @IsString()
  sourceType?: string;

  @IsOptional()
  @IsString()
  connectionMode?: string;

  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  syncMode?: string;
}