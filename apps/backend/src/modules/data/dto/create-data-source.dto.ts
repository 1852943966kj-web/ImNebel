import { IsObject, IsOptional, IsString } from 'class-validator';

export class CreateDataSourceDto {
  @IsString()
  sourceCode!: string;

  @IsString()
  sourceName!: string;

  @IsString()
  sourceType!: string;

  @IsString()
  connectionMode!: string;

  @IsObject()
  config!: Record<string, unknown>;

  @IsOptional()
  @IsString()
  syncMode?: string;
}