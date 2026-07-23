export interface ResourceRequestGuardInput {
  requestedResourceId: string;
  currentResourceId: string;
  requestedGeneration: number;
  currentGeneration: number;
  requestVersionCurrent?: boolean;
}

export function canApplyResourceRequest(input: ResourceRequestGuardInput): boolean {
  return input.requestedResourceId === input.currentResourceId
    && input.requestedGeneration === input.currentGeneration
    && input.requestVersionCurrent !== false;
}
