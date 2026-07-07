import { Allow, IsArray, IsOptional, IsString } from 'class-validator';

export class UpdateAnalysisTableDto {
  @IsOptional()
  @IsString()
  tableName?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  selectedTable?: string;

  @IsOptional()
  @Allow()
  flowConfig?: Array<Record<string, unknown>> | Record<string, unknown>;

  @IsOptional()
  @IsArray()
  chartDefs?: Array<Record<string, unknown>>;

  @IsOptional()
  @IsArray()
  tableRelations?: Array<Record<string, unknown>>;
}
