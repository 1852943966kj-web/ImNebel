import { IsOptional, IsString } from 'class-validator';

export class CreateDashboardAccessRuleDto {
  @IsString()
  subjectType!: string;

  @IsString()
  subjectId!: string;

  @IsOptional()
  @IsString()
  subjectName?: string;
}