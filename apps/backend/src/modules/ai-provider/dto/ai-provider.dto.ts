import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type {
  CopyAiProviderInput,
  CreateAiProviderInput,
  UpdateAiProviderInput,
} from '../ai-provider.types';

const CODE_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

export class CreateAiProviderDto implements CreateAiProviderInput {
  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(64)
  providerCode!: string;

  @IsString()
  @MaxLength(128)
  providerName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  description?: string | null;

  @IsOptional()
  @IsIn(['openai_compatible'])
  providerType?: 'openai_compatible';

  @IsString()
  @MaxLength(2048)
  baseUrl!: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  apiPath?: string;

  @IsString()
  @MaxLength(128)
  defaultModel!: string;

  @IsOptional()
  @IsIn(['bearer', 'api_key_header'])
  authType?: 'bearer' | 'api_key_header';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  authHeaderName?: string | null;

  @IsOptional()
  @IsObject()
  customHeaders?: Record<string, string>;

  @IsString()
  @MaxLength(8192)
  apiKey!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1000)
  @Max(120_000)
  requestTimeoutMs?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1024)
  @Max(16 * 1024 * 1024)
  maxResponseBytes?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  requestsPerMinute?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  maxConcurrency?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(2)
  temperature?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65_536)
  maxOutputTokens?: number;
}

export class UpdateAiProviderDto implements UpdateAiProviderInput {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  providerName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  baseUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  apiPath?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  defaultModel?: string;

  @IsOptional()
  @IsIn(['bearer', 'api_key_header'])
  authType?: 'bearer' | 'api_key_header';

  @IsOptional()
  @IsString()
  @MaxLength(64)
  authHeaderName?: string | null;

  @IsOptional()
  @IsObject()
  customHeaders?: Record<string, string>;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1000)
  @Max(120_000)
  requestTimeoutMs?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1024)
  @Max(16 * 1024 * 1024)
  maxResponseBytes?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  requestsPerMinute?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  maxConcurrency?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(2)
  temperature?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65_536)
  maxOutputTokens?: number;
}

export class CopyAiProviderDto implements CopyAiProviderInput {
  @IsString()
  @Matches(CODE_PATTERN)
  @MaxLength(64)
  providerCode!: string;

  @IsString()
  @MaxLength(128)
  providerName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  description?: string | null;

  @IsString()
  @MaxLength(8192)
  apiKey!: string;
}

export class RotateAiProviderSecretDto {
  @IsString()
  @MaxLength(8192)
  apiKey!: string;
}

export class SetAiProviderStatusDto {
  @IsIn(['active', 'inactive'])
  status!: 'active' | 'inactive';
}
