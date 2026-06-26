import { IsString } from 'class-validator';

export class ValidateComputedFieldDto {
  @IsString()
  formulaExpr!: string;
}