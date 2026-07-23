import { IsIn, IsOptional, IsString } from 'class-validator';

export class CreateFieldRuleDto {
  @IsString()
  fieldCode!: string;

  @IsString()
  @IsIn(['all', 'user', 'dept', 'role'])
  subjectType!: string;

  @IsString()
  subjectId!: string;

  @IsString()
  @IsIn(['hidden', 'mask'])
  accessType!: string;

  @IsOptional()
  @IsString()
  maskPattern?: string;
}
