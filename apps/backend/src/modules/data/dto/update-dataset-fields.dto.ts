import { IsArray, IsBoolean, IsOptional, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

class DatasetFieldItemDto {
  @IsString()
  fieldId!: string;

  @IsOptional()
  @IsString()
  businessFieldCode?: string;

  @IsOptional()
  @IsString()
  businessFieldName?: string;

  @IsOptional()
  @IsString()
  fieldType?: string;

  @IsOptional()
  @IsBoolean()
  isFilterable?: boolean;

  @IsOptional()
  @IsBoolean()
  isGroupable?: boolean;

  @IsOptional()
  @IsBoolean()
  isAggregatable?: boolean;

  @IsOptional()
  @IsString()
  defaultAggType?: string | null;

  @IsOptional()
  @IsString()
  displayFormat?: string | null;

  @IsOptional()
  @IsString()
  numberFormat?: string | null;

  @IsOptional()
  @IsBoolean()
  isHidden?: boolean;
}

export class UpdateDatasetFieldsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DatasetFieldItemDto)
  fields!: DatasetFieldItemDto[];
}
