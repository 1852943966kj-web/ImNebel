import { IsOptional, IsString } from 'class-validator';

export class UpdateComputedFieldDto {
  @IsOptional()
  @IsString()
  fieldCode?: string;

  @IsOptional()
  @IsString()
  fieldName?: string;

  @IsOptional()
  @IsString()
  formulaExpr?: string;

  @IsOptional()
  @IsString()
  returnType?: string;

  @IsOptional()
  @IsString()
  description?: string;
}
