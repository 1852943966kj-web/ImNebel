import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateAiHtmlLocalPatchTaskDto {
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  assetVersionId!: string;

  @IsString()
  @Matches(/^sha256:[0-9a-f]{64}$/)
  bundleFingerprint!: string;

  @IsString()
  @Matches(/^sha256:[0-9a-f]{64}$/)
  editIndexFingerprint!: string;

  @IsString()
  @Matches(/^[A-Za-z][A-Za-z0-9_-]{0,127}$/)
  blockId!: string;

  @IsOptional()
  @IsString()
  @Matches(/^(?:block|edit):[A-Za-z][A-Za-z0-9_:-]{0,255}$/)
  nodeId?: string | null;

  @IsOptional()
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  providerId?: string;

  @IsString()
  @MaxLength(4_000)
  prompt!: string;

  @IsOptional()
  @IsInt()
  @Min(1_000)
  @Max(600_000)
  totalTimeoutMs?: number;
}
