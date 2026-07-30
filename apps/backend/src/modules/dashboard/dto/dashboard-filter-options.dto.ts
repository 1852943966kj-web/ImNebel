import { IsArray, IsObject } from 'class-validator';

export class DraftDashboardFilterOptionsDto {
  @IsObject()
  filterComponent!: Record<string, unknown>;

  @IsArray()
  @IsObject({ each: true })
  targetComponents!: Array<Record<string, unknown>>;
}
