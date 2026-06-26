import { IsOptional, IsString } from 'class-validator';

export class CreateComputedFieldDto {
  @IsString()
  fieldCode!: string;

  @IsString()
  fieldName!: string;

  @IsString()
  formulaExpr!: string;

  @IsString()
  returnType!: string;

  @IsOptional()
  @IsString()
  description?: string;
}