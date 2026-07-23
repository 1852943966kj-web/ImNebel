import { IsString, MaxLength } from 'class-validator';

export class PromoteAiHtmlCandidateDto {
  @IsString()
  @MaxLength(128)
  assetName!: string;
}
