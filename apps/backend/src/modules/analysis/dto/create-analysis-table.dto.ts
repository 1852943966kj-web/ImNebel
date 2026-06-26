import { IsArray, IsOptional, IsString } from 'class-validator';

export class CreateAnalysisTableDto {
  @IsString()
  tableCode!: string;

  @IsString()
  tableName!: string;

  @IsString()
  datasetId!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsArray()
  flowConfig?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsArray()
  chartDefs?: Array<Record<string, unknown>>;
}
