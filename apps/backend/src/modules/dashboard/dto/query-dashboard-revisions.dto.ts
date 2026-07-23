import { IsOptional, IsString } from 'class-validator';

export class QueryDashboardRevisionsDto {
  @IsOptional()
  @IsString()
  sinceJournalRevision?: string;
}
