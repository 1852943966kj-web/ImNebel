import { IsOptional, IsString } from 'class-validator';

export class UpdateDatasetDto {
  @IsOptional()
  @IsString()
  datasetName?: string;

  @IsOptional()
  @IsString()
  description?: string;
}