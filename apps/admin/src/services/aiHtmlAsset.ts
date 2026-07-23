import { apiGet, apiPost } from "./api";
import {
  validateAiHtmlEditSessionDescriptor,
  validateAiHtmlLocalPatchTaskDescriptor,
  validateAiHtmlMockPreviewDescriptor,
  validateAiHtmlMockQueryResult,
} from "@sanqingqi/schemas";
import type {
  AiHtmlMockPreviewDescriptor,
  AiHtmlMockQueryRequest,
  AiHtmlMockQueryResult,
} from "../types/ai-html-mock-preview";

const assetPath = (assetId: string) =>
  `/api/admin/ai-html-assets/${encodeURIComponent(assetId)}`;

export type CreateAiHtmlLocalPatchTaskPayload = {
  assetVersionId: string;
  bundleFingerprint: string;
  editIndexFingerprint: string;
  blockId: string;
  nodeId?: string | null;
  providerId: string;
  prompt: string;
  totalTimeoutMs?: number;
};

export async function getAiHtmlMockPreview(assetId: string) {
  const payload = await apiGet<unknown>(`${assetPath(assetId)}/mock-preview`);
  const validation = validateAiHtmlMockPreviewDescriptor(payload);
  if (!validation.ok) {
    throw new TypeError(
      `模拟预览描述不符合合同：${validation.issues[0]?.code || "UNKNOWN"}`,
    );
  }
  return validation.value satisfies AiHtmlMockPreviewDescriptor;
}

export async function getAiHtmlEditSession(
  assetId: string,
  versionId?: string,
) {
  const query = versionId ? `?versionId=${encodeURIComponent(versionId)}` : "";
  const payload = await apiGet<unknown>(
    `${assetPath(assetId)}/edit-session${query}`,
  );
  const validation = validateAiHtmlEditSessionDescriptor(payload);
  if (!validation.ok) {
    throw new TypeError(
      `编辑会话描述不符合合同：${validation.issues[0]?.code || "UNKNOWN"}`,
    );
  }
  return validation.value;
}

export async function createAiHtmlLocalPatchTask(
  assetId: string,
  payload: CreateAiHtmlLocalPatchTaskPayload,
) {
  const result = await apiPost<unknown>(
    `${assetPath(assetId)}/local-patch-tasks`,
    payload,
  );
  return validateLocalPatchTask(result);
}

export async function getAiHtmlLocalPatchTask(assetId: string, taskId: string) {
  const result = await apiGet<unknown>(
    `${assetPath(assetId)}/local-patch-tasks/${encodeURIComponent(taskId)}`,
  );
  return validateLocalPatchTask(result);
}

export async function cancelAiHtmlLocalPatchTask(
  assetId: string,
  taskId: string,
) {
  const result = await apiPost<unknown>(
    `${assetPath(assetId)}/local-patch-tasks/${encodeURIComponent(taskId)}/cancel`,
  );
  return validateLocalPatchTask(result);
}

export async function queryAiHtmlMockPreview(
  assetId: string,
  queryId: string,
  payload: AiHtmlMockQueryRequest,
) {
  const result = await apiPost<unknown>(
    `${assetPath(assetId)}/mock-preview/queries/${encodeURIComponent(queryId)}`,
    payload,
  );
  const validation = validateAiHtmlMockQueryResult(result);
  if (!validation.ok) {
    throw new TypeError(
      `模拟查询结果不符合合同：${validation.issues[0]?.code || "UNKNOWN"}`,
    );
  }
  return validation.value satisfies AiHtmlMockQueryResult;
}

function validateLocalPatchTask(input: unknown) {
  const validation = validateAiHtmlLocalPatchTaskDescriptor(input);
  if (!validation.ok) {
    throw new TypeError(
      `局部补丁任务不符合合同：${validation.issues[0]?.code || "UNKNOWN"}`,
    );
  }
  return validation.value;
}
