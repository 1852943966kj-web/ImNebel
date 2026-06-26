import { IsOptional, IsString } from 'class-validator';

export class CreateDatasetDto {
  @IsString()
  datasetCode!: string;

  @IsString()
  datasetName!: string;

  @IsString()
  sourceId!: string;

  @IsOptional()
  @IsString()
  description?: string;
}