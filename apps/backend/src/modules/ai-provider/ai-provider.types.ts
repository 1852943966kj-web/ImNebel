import type {
  AiProviderAuthType,
  AiProviderHealthStatus,
  AiProviderRequestStatus,
  AiProviderStatus,
  AiProviderType,
} from '../../database/enums/ai-provider.enums';

export type CreateAiProviderInput = {
  providerCode: string;
  providerName: string;
  description?: string | null;
  providerType?: AiProviderType | 'openai_compatible';
  baseUrl: string;
  apiPath?: string;
  defaultModel: string;
  authType?: AiProviderAuthType | 'bearer' | 'api_key_header';
  authHeaderName?: string | null;
  customHeaders?: Record<string, string>;
  apiKey: string;
  requestTimeoutMs?: number;
  maxResponseBytes?: number;
  requestsPerMinute?: number;
  maxConcurrency?: number;
  temperature?: number;
  maxOutputTokens?: number;
};

export type UpdateAiProviderInput = Partial<
  Pick<
    CreateAiProviderInput,
    | 'providerName'
    | 'description'
    | 'baseUrl'
    | 'apiPath'
    | 'defaultModel'
    | 'authType'
    | 'authHeaderName'
    | 'customHeaders'
    | 'requestTimeoutMs'
    | 'maxResponseBytes'
    | 'requestsPerMinute'
    | 'maxConcurrency'
    | 'temperature'
    | 'maxOutputTokens'
  >
>;

export type AiProviderView = {
  id: string;
  providerCode: string;
  providerName: string;
  description: string | null;
  providerType: AiProviderType;
  baseUrl: string;
  apiPath: string;
  defaultModel: string;
  authType: AiProviderAuthType;
  authHeaderName: string | null;
  customHeaders: Record<string, string>;
  status: AiProviderStatus;
  healthStatus: AiProviderHealthStatus;
  isDefault: boolean;
  configRevision: string;
  requestTimeoutMs: number;
  maxResponseBytes: number;
  requestsPerMinute: number;
  maxConcurrency: number;
  temperature: number;
  maxOutputTokens: number;
  lastHealthCheckedAt: Date | null;
  lastHealthLatencyMs: number | null;
  hasSecret: boolean;
  secretVersionNo: number | null;
  createdAt?: Date;
  updatedAt?: Date;
};

export type AiProviderInvocationSnapshot = {
  providerId: string;
  providerCode: string;
  providerName: string;
  providerType: AiProviderType;
  baseUrl: string;
  apiPath: string;
  defaultModel: string;
  authType: AiProviderAuthType;
  authHeaderName: string | null;
  customHeaders: Record<string, string>;
  requestTimeoutMs: number;
  maxResponseBytes: number;
  requestsPerMinute: number;
  maxConcurrency: number;
  temperature: number;
  maxOutputTokens: number;
  configRevision: string;
  secretVersionId: string;
  secretVersionNo: number;
  apiKey: string;
};

export type AiProviderHealthResult = {
  healthy: boolean;
  latencyMs: number;
  checkedBy?: string | null;
  httpStatus?: number | null;
  errorCode?: string | null;
  diagnostic?: Record<string, unknown>;
};

export type AiProviderUsageInput = {
  providerId: string;
  secretVersionId: string;
  configRevision: string;
  requestId: string;
  operation: string;
  modelName: string;
  requestStatus: AiProviderRequestStatus;
  httpStatus?: number | null;
  errorCode?: string | null;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  latencyMs: number;
  actorId?: string | null;
};

export type CopyAiProviderInput = {
  providerCode: string;
  providerName: string;
  description?: string | null;
  apiKey: string;
};

export type AiProviderOption = {
  id: string;
  providerCode: string;
  providerName: string;
  defaultModel: string;
  isDefault: boolean;
};
