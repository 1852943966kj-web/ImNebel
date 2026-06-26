import { IsArray, IsString } from 'class-validator';

export class SaveRolePermissionsDto {
  @IsArray()
  @IsString({ each: true })
  permissionCodes!: string[];
}