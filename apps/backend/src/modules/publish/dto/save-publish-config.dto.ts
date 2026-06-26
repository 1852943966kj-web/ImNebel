import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class SavePublishConfigDto {
  @IsOptional()
  @IsString()
  catalogId?: string;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  isHomeRecommend?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortWeight?: number;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  allowExport?: boolean;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  inheritDataRule?: boolean;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  allowCrossDept?: boolean;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roleIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  deptIds?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  userIds?: string[];
}
