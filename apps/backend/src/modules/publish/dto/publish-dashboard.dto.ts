import { IsNotEmpty, IsString } from 'class-validator';

export class PublishDashboardDto {
  @IsString()
  @IsNotEmpty()
  expectedConfigRevision!: string;
}
