import {
  apiGet,
  apiPost,
  apiPut,
} from './api';
import type {
  SchemaDiscoveryResponse,
  SemanticModelDefinition,
  SemanticModelDetail,
  SemanticModelRecord,
  SemanticModelSnapshot,
  SemanticModelValidationResult,
  SemanticModelValidationResponse,
} from '../types/semantic-model';

export function listSemanticModels() {
  return apiGet<SemanticModelRecord[]>('/api/admin/semantic-models');
}

export function getSemanticModel(modelId: string) {
  return apiGet<SemanticModelDetail>(
    `/api/admin/semantic-models/${encodeURIComponent(modelId)}`,
  );
}

export function createSemanticModel(payload: {
  modelCode: string;
  modelName: string;
  description?: string | null;
}) {
  return apiPost<SemanticModelSnapshot>('/api/admin/semantic-models', payload);
}

export function createSemanticModelDraft(
  modelId: string,
  sourceVersionId?: string,
) {
  return apiPost<SemanticModelSnapshot>(
    `/api/admin/semantic-models/${encodeURIComponent(modelId)}/versions`,
    sourceVersionId ? { sourceVersionId } : {},
  );
}

export function getSemanticModelVersion(versionId: string) {
  return apiGet<SemanticModelSnapshot>(
    `/api/admin/semantic-model-versions/${encodeURIComponent(versionId)}`,
  );
}

export function saveSemanticModelDefinition(
  versionId: string,
  definition: SemanticModelDefinition,
  expectedRevision: string,
) {
  return apiPut<SemanticModelSnapshot & { validation: SemanticModelValidationResult }>(
    `/api/admin/semantic-model-versions/${encodeURIComponent(versionId)}/definition`,
    { ...definition, expectedRevision },
  );
}

export function validateSemanticModelDefinition(
  versionId: string,
  definition: SemanticModelDefinition,
  expectedRevision: string,
) {
  return apiPost<SemanticModelValidationResponse>(
    `/api/admin/semantic-model-versions/${encodeURIComponent(versionId)}/validate`,
    { ...definition, expectedRevision },
  );
}

export function publishSemanticModelVersion(
  versionId: string,
  expectedRevision: string,
) {
  return apiPost<SemanticModelSnapshot>(
    `/api/admin/semantic-model-versions/${encodeURIComponent(versionId)}/publish`,
    { expectedRevision },
  );
}

export function discoverDataSourceSchema(
  sourceId: string,
  selectedTableKeys: string[],
) {
  return apiPost<SchemaDiscoveryResponse>(
    `/api/admin/data-sources/${encodeURIComponent(sourceId)}/schema/discover`,
    { selectedTableKeys },
  );
}
