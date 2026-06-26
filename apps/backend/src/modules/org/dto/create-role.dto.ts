import { IsOptional, IsString } from 'class-validator';

export class CreateRoleDto {
  @IsString()
  roleCode!: string;

  @IsString()
  roleName!: string;

  @IsOptional()
  @IsString()
  roleType?: string;

  @IsOptional()
  @IsString()
  description?: string;
}