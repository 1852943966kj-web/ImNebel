import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PageQueryDto } from '../../../common/dto/page-query.dto';
import type {
  CreateAiGenerationTaskInput,
  RetryAiGenerationTaskInput,
} from '../ai-generation.types';

const BIGINT_ID_PATTERN = /^[1-9][0-9]*$/;

export class CreateAiGenerationTaskDto implements CreateAiGenerationTaskInput {
  @IsString()
  @Matches(BIGINT_ID_PATTERN)
  semanticModelVersionId!: string;

  @IsOptional()
  @IsString()
  @Matches(BIGINT_ID_PATTERN)
  providerId?: string;

  @IsString()
  @MaxLength(20_000)
  prompt!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  maxAttempts?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1_000)
  @Max(600_000)
  totalTimeoutMs?: number;
}

export class RetryAiGenerationTaskDto implements RetryAiGenerationTaskInput {
  @IsString()
  @MaxLength(20_000)
  prompt!: string;
}

export class QueryAiGenerationTasksDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['queued', 'running', 'succeeded', 'failed', 'cancelled'])
  status?: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  override pageSize: number = 20;
}
