export type AiProviderStatus = "active" | "inactive";
export type AiProviderHealthStatus = "untested" | "healthy" | "unhealthy";
export type AiProviderAuthType = "bearer" | "api_key_header";

export interface AiProviderRecord {
  id: string;
  providerCode: string;
  providerName: string;
  description: string | null;
  providerType: "openai_compatible";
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
  lastHealthCheckedAt: string | null;
  lastHealthLatencyMs: number | null;
  hasSecret: boolean;
  secretVersionNo: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface SaveAiProviderPayload {
  providerCode: string;
  providerName: string;
  description?: string | null;
  providerType?: "openai_compatible";
  baseUrl: string;
  apiPath?: string;
  defaultModel: string;
  authType?: AiProviderAuthType;
  authHeaderName?: string | null;
  customHeaders?: Record<string, string>;
  apiKey?: string;
  requestTimeoutMs?: number;
  maxResponseBytes?: number;
  requestsPerMinute?: number;
  maxConcurrency?: number;
  temperature?: number;
  maxOutputTokens?: number;
}

export interface AiProviderHealthLog {
  id: string;
  providerId: string;
  secretVersionId: string;
  configRevision: string;
  healthStatus: Exclude<AiProviderHealthStatus, "untested">;
  errorCode: string | null;
  httpStatus: number | null;
  latencyMs: number;
  diagnosticJson: Record<string, unknown>;
  checkedBy: string | null;
  createdAt: string;
}

export interface AiProviderAuditLog {
  id: string;
  operatorUserId: string;
  moduleCode: string;
  actionCode: string;
  objectType: string;
  objectId: string | null;
  objectName: string | null;
  resultStatus: string;
  requestSnapshot: Record<string, unknown>;
  createdAt: string;
}

export interface AiProviderTestResult {
  healthy: boolean;
  providerId: string;
  latencyMs: number;
  errorCode: string | null;
  httpStatus: number | null;
  applied: boolean;
  provider: AiProviderRecord;
}
