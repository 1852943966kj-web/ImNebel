import { IsOptional, IsString } from 'class-validator';

export class CreateUserDto {
  @IsString()
  userCode!: string;

  @IsString()
  username!: string;

  @IsOptional()
  @IsString()
  mobile?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  deptId?: string;

  @IsOptional()
  @IsString()
  adminLevel?: string;

  @IsOptional()
  @IsString()
  password?: string;
}
