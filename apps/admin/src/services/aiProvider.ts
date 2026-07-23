import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "./api";
import type {
  AiProviderAuditLog,
  AiProviderHealthLog,
  AiProviderRecord,
  AiProviderTestResult,
  SaveAiProviderPayload,
} from "../types/ai-provider";

const providerPath = (providerId: string) =>
  `/api/admin/ai-provider-configs/${encodeURIComponent(providerId)}`;

export function listAiProviders() {
  return apiGet<AiProviderRecord[]>("/api/admin/ai-provider-configs");
}

export function getAiProvider(providerId: string) {
  return apiGet<AiProviderRecord>(providerPath(providerId));
}

export function createAiProvider(
  payload: SaveAiProviderPayload & { apiKey: string },
) {
  return apiPost<AiProviderRecord>("/api/admin/ai-provider-configs", payload);
}

export function updateAiProvider(
  providerId: string,
  payload: Omit<SaveAiProviderPayload, "providerCode" | "apiKey">,
) {
  return apiPut<AiProviderRecord>(providerPath(providerId), payload);
}

export function copyAiProvider(
  providerId: string,
  payload: {
    providerCode: string;
    providerName: string;
    description?: string | null;
    apiKey: string;
  },
) {
  return apiPost<AiProviderRecord>(`${providerPath(providerId)}/copy`, payload);
}

export function deleteAiProvider(providerId: string) {
  return apiDelete<{
    id: string;
    providerCode: string;
    providerName: string;
  }>(providerPath(providerId));
}

export function testAiProvider(providerId: string) {
  return apiPost<AiProviderTestResult>(`${providerPath(providerId)}/test`);
}

export function rotateAiProviderSecret(providerId: string, apiKey: string) {
  return apiPost<AiProviderRecord>(
    `${providerPath(providerId)}/rotate-secret`,
    { apiKey },
  );
}

export function setAiProviderStatus(
  providerId: string,
  status: "active" | "inactive",
) {
  return apiPatch<AiProviderRecord>(`${providerPath(providerId)}/status`, {
    status,
  });
}

export function setDefaultAiProvider(providerId: string) {
  return apiPost<AiProviderRecord>(`${providerPath(providerId)}/set-default`);
}

export function listAiProviderHealthLogs(providerId: string) {
  return apiGet<AiProviderHealthLog[]>(
    `${providerPath(providerId)}/health-logs`,
  );
}

export function listAiProviderAuditLogs(providerId: string) {
  return apiGet<AiProviderAuditLog[]>(`${providerPath(providerId)}/audit-logs`);
}
