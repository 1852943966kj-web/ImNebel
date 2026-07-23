export class DashboardSyncCoordinator {
  private configGeneration = 0;
  private readonly componentGenerations = new Map<string, number>();

  beginConfig() {
    this.configGeneration += 1;
    this.componentGenerations.clear();
    return this.configGeneration;
  }

  currentConfig() {
    return this.configGeneration;
  }

  beginComponent(id: string) {
    const next = (this.componentGenerations.get(id) ?? 0) + 1;
    this.componentGenerations.set(id, next);
    return next;
  }

  acceptComponent(id: string, componentGeneration: number, configGeneration: number) {
    return configGeneration === this.configGeneration &&
      componentGeneration === this.componentGenerations.get(id);
  }
}

export type ComponentResponseGenerationInput = {
  currentGeneration: number;
  responseGeneration: number;
  responseComponentId?: string;
  expectedComponentId?: string;
};

export function shouldAcceptComponentResponse(input: ComponentResponseGenerationInput): boolean {
  if (Number(input.responseGeneration) !== Number(input.currentGeneration)) return false;
  if (input.expectedComponentId && input.responseComponentId && input.expectedComponentId !== input.responseComponentId) return false;
  return true;
}
