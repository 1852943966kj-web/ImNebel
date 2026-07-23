import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { SchemaDiscoveryRequest } from '../schema-discovery.types';

export class DiscoverSchemaDto implements SchemaDiscoveryRequest {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(128)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(512, { each: true })
  selectedTableKeys?: string[];
}
