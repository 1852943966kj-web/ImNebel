export enum AiHtmlAssetStatus {
  EDITABLE = 'editable',
  ARCHIVED = 'archived',
}

export enum AiHtmlAssetVersionSourceKind {
  GENERATION = 'generation',
  LOCAL_PATCH = 'local_patch',
}

export enum AiHtmlLocalPatchTaskStatus {
  QUEUED = 'queued',
  RUNNING = 'running',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}
