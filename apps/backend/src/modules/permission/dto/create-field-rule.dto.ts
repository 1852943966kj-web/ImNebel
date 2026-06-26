import { IsOptional, IsString } from 'class-validator';

export class CreateFieldRuleDto {
  @IsString()
  fieldCode!: string;

  @IsString()
  subjectType!: string;

  @IsString()
  subjectId!: string;

  @IsString()
  accessType!: string;

  @IsOptional()
  @IsString()
  maskPattern?: string;
}