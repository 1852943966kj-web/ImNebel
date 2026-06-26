import { IsOptional, IsString } from 'class-validator';

export class SaveDashboardVersionDto {
  @IsOptional()
  @IsString()
  versionNote?: string;
}
