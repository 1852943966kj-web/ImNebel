import { IsOptional, IsString } from 'class-validator';

export class CreateDepartmentDto {
  @IsString()
  deptCode!: string;

  @IsString()
  deptName!: string;

  @IsOptional()
  @IsString()
  parentId?: string;

  @IsOptional()
  @IsString()
  deptPath?: string;
}