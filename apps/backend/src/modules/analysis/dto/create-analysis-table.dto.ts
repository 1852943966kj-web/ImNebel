import { Allow, IsArray, IsOptional, IsString } from 'class-validator';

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
  @Allow()
  flowConfig?: Array<Record<string, unknown>> | Record<string, unknown>;

  @IsOptional()
  @IsArray()
  chartDefs?: Array<Record<string, unknown>>;
}
