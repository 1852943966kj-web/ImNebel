import { IsArray, IsOptional, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

class FieldMappingItemDto {
  @IsString()
  physicalFieldName!: string;

  @IsString()
  standardFieldCode!: string;

  @IsString()
  standardFieldName!: string;

  @IsOptional()
  @IsString()
  mappingNote?: string;
}

export class UpdateFieldMappingsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FieldMappingItemDto)
  fields!: FieldMappingItemDto[];
}