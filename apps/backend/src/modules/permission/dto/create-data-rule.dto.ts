import { IsInt, IsObject, IsOptional, IsString } from 'class-validator';

export class CreateDataRuleDto {
  @IsString()
  subjectType!: string;

  @IsString()
  subjectId!: string;

  @IsString()
  fieldCode!: string;

  @IsString()
  operator!: string;

  @IsObject()
  ruleValue!: Record<string, unknown>;

  @IsOptional()
  @IsInt()
  priority?: number;
}