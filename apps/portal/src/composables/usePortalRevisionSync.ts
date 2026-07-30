export type PortalRevisionIdentity = {
  dashboardId: string;
  publishRevision: string;
  dataRevision: string;
  permissionRevision: string;
  dashboardConfigRevision: string;
  presentationPolicyVersion: string;
  presentationPolicyFingerprint: string;
};

export type PortalRevisionResponse = {
  status: number;
  etag?: string;
  data: PortalRevisionIdentity | null;
};

export type PortalRevisionState = {
  revision: PortalRevisionIdentity | null;
  etag?: string;
};

export type PortalRevisionActivation = {
  revision: PortalRevisionIdentity;
  commit?: () => void;
};

type PortalRevisionActivationResult = PortalRevisionIdentity | PortalRevisionActivation | void;

const PORTAL_REVISION_IDENTITY_KEYS = [
  'dashboardId',
  'publishRevision',
  'dataRevision',
  'permissionRevision',
  'dashboardConfigRevision',
  'presentationPolicyVersion',
  'presentationPolicyFingerprint',
] as const satisfies ReadonlyArray<keyof PortalRevisionIdentity>;

export function parsePortalRevisionIdentity(value: unknown): PortalRevisionIdentity | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const identity = Object.fromEntries(PORTAL_REVISION_IDENTITY_KEYS.map((key) => {
    const field = record[key];
    return [key, typeof field === 'string' ? field.trim() : ''];
  })) as PortalRevisionIdentity;
  return PORTAL_REVISION_IDENTITY_KEYS.every((key) => identity[key].length > 0)
    ? identity
    : null;
}

export function samePortalRevisionIdentity(
  actual: PortalRevisionIdentity | null | undefined,
  expected: PortalRevisionIdentity | null | undefined,
): boolean {
  if (!actual || !expected) return actual === expected;
  return PORTAL_REVISION_IDENTITY_KEYS.every((key) => actual[key] === expected[key]);
}

export type PortalPartialDataGuardDecision = {
  apply: boolean;
  clearProtected: boolean;
  reconcile: boolean;
};

export function resolvePortalPartialDataGuard(input: {
  committedRevision: PortalRevisionIdentity | null | undefined;
  requestRevision: PortalRevisionIdentity;
  responseRevision: PortalRevisionIdentity;
  coordinatedRevisionTarget: boolean;
}): PortalPartialDataGuardDecision {
  if (!input.coordinatedRevisionTarget
    && !samePortalRevisionIdentity(input.committedRevision, input.requestRevision)) {
    return { apply: false, clearProtected: false, reconcile: false };
  }
  if (samePortalRevisionIdentity(input.responseRevision, input.requestRevision)) {
    return { apply: true, clearProtected: false, reconcile: false };
  }
  const permissionChanged = input.responseRevision.dashboardId === input.requestRevision.dashboardId
    && input.responseRevision.permissionRevision !== input.requestRevision.permissionRevision;
  return { apply: false, clearProtected: permissionChanged, reconcile: true };
}

export function enforcePortalPartialDataGuard(
  decision: PortalPartialDataGuardDecision,
  effects: {
    clearProtected: () => void;
    reconcile: () => void;
  },
): boolean {
  if (decision.apply) return true;
  if (decision.clearProtected) effects.clearProtected();
  if (decision.reconcile) effects.reconcile();
  return false;
}

function portalComponentId(component: unknown): string {
  if (typeof component === 'string') return component.trim();
  if (!component || typeof component !== 'object') return '';
  const record = component as Record<string, unknown>;
  return String(record.id ?? '').trim()
    || String(record.componentCode ?? '').trim()
    || String(record.componentId ?? '').trim();
}

export function portalDashboardDataComponentIds(components: unknown[]): string[] {
  const ids = (Array.isArray(components) ? components : [])
    .filter((component) => {
      if (!component || typeof component !== 'object') return false;
      const record = component as Record<string, unknown>;
      const kind = String(record.innerType ?? record.componentType ?? '').trim();
      return kind === 'chart' || kind === 'metricCard';
    })
    .map(portalComponentId)
    .filter(Boolean);
  return [...new Set(ids)];
}

export function hasExactPortalComponentSet(
  expectedComponentIds: string[],
  responseComponents: unknown[],
): boolean {
  const expectedIds = expectedComponentIds.map((id) => String(id).trim());
  const responseIds = responseComponents.map(portalComponentId);
  if (expectedIds.some((id) => !id) || responseIds.some((id) => !id)) return false;
  const expectedSet = new Set(expectedIds);
  const responseSet = new Set(responseIds);
  if (expectedSet.size !== expectedIds.length || responseSet.size !== responseIds.length) return false;
  if (expectedSet.size !== responseSet.size) return false;
  return [...expectedSet].every((id) => responseSet.has(id));
}

export type PortalDataApplyPlan<T> = {
  apply: boolean;
  components: T[];
  reason?: 'component-set-mismatch' | 'coordinated-request-stale' | 'local-request-stale';
};

export function resolvePortalDataApplyPlan<T>(input: {
  coordinatedRevisionTarget: boolean;
  expectedComponentIds: string[];
  responseComponents: T[];
  currentResponseComponents: T[];
  requestStillFullyCurrent: boolean;
}): PortalDataApplyPlan<T> {
  if (!hasExactPortalComponentSet(input.expectedComponentIds, input.responseComponents)) {
    return { apply: false, components: [], reason: 'component-set-mismatch' };
  }
  if (input.coordinatedRevisionTarget) {
    return input.requestStillFullyCurrent
      ? { apply: true, components: [...input.responseComponents] }
      : { apply: false, components: [], reason: 'coordinated-request-stale' };
  }
  if (input.expectedComponentIds.length > 0 && input.currentResponseComponents.length === 0) {
    return { apply: false, components: [], reason: 'local-request-stale' };
  }
  return { apply: true, components: [...input.currentResponseComponents] };
}

type TimerHandle = ReturnType<typeof setTimeout> | number | unknown;

export type PortalRevisionSyncOptions = {
  initialState?: PortalRevisionState;
  fetchRevision: (etag?: string) => Promise<PortalRevisionResponse>;
  onReload?: (revision: PortalRevisionIdentity) => PortalRevisionActivationResult | Promise<PortalRevisionActivationResult>;
  onRefreshData?: (revision: PortalRevisionIdentity) => PortalRevisionActivationResult | Promise<PortalRevisionActivationResult>;
  onRevalidatePermission?: (revision: PortalRevisionIdentity) => PortalRevisionActivationResult | Promise<PortalRevisionActivationResult>;
  onCommit?: (state: PortalRevisionState) => void;
  isVisible?: () => boolean;
  setTimer?: (callback: () => void, delayMs: number) => TimerHandle;
  clearTimer?: (handle: TimerHandle) => void;
  random?: () => number;
};

function clampRandom(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0.5));
}

export function nextPortalPollDelayMs(randomValue: number = Math.random()): number {
  return Math.round(10_000 * (0.8 + clampRandom(randomValue) * 0.4));
}

export function acceptPortalDataResponse(
  response: Partial<PortalRevisionIdentity> | null | undefined,
  expectedRevision: string | PortalRevisionIdentity | null | undefined,
): boolean {
  if (expectedRevision && typeof expectedRevision === 'object') {
    return samePortalRevisionIdentity(response as PortalRevisionIdentity, expectedRevision);
  }
  const responseRevision = String(response?.publishRevision ?? '').trim();
  const currentRevision = String(expectedRevision ?? '').trim();
  return Boolean(responseRevision && currentRevision && responseRevision === currentRevision);
}

function defaultVisible() {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

function defaultSetTimer(callback: () => void, delayMs: number): TimerHandle {
  return setTimeout(callback, delayMs);
}

function defaultClearTimer(handle: TimerHandle) {
  clearTimeout(handle as ReturnType<typeof setTimeout>);
}

export class PortalRevisionSyncCoordinator {
  private state: PortalRevisionState;
  private timer: TimerHandle | null = null;
  private running = false;
  private revisionEpoch = 0;
  private checkInFlight: Promise<void> | null = null;

  constructor(private readonly options: PortalRevisionSyncOptions) {
    this.state = {
      revision: options.initialState?.revision ?? null,
      etag: options.initialState?.etag,
    };
    this.handleFocus = this.handleFocus.bind(this);
    this.handleVisibilityChange = this.handleVisibilityChange.bind(this);
  }

  start() {
    this.running = true;
    this.scheduleNext();
  }

  stop() {
    this.running = false;
    this.clearScheduled();
    this.invalidatePendingCheck();
  }

  commitState(next: PortalRevisionState) {
    this.invalidatePendingCheck();
    this.replaceState(next);
  }

  getState(): PortalRevisionState {
    return { revision: this.state.revision, etag: this.state.etag };
  }

  async handleFocus() {
    if (!this.isVisible()) return;
    await this.checkNow();
  }

  async handleVisibilityChange() {
    if (!this.isVisible()) {
      this.clearScheduled();
      return;
    }
    try {
      await this.checkNow();
    } finally {
      this.scheduleNext();
    }
  }

  checkNow(): Promise<void> {
    if (!this.isVisible()) return Promise.resolve();
    if (this.checkInFlight) return this.checkInFlight;
    const epoch = this.revisionEpoch;
    const pending = this.performCheck(epoch).finally(() => {
      if (this.checkInFlight === pending) this.checkInFlight = null;
    });
    this.checkInFlight = pending;
    return pending;
  }

  scheduleNext() {
    this.clearScheduled();
    if (!this.running || !this.isVisible()) return;
    const delay = nextPortalPollDelayMs((this.options.random ?? Math.random)());
    this.timer = this.setTimer(async () => {
      try {
        await this.checkNow();
      } catch {
        // Keep the committed identity and retry on the next scheduled check.
      } finally {
        this.scheduleNext();
      }
    }, delay);
  }

  private async performCheck(epoch: number) {
    const capturedState = this.getState();
    const response = await this.options.fetchRevision(capturedState.etag);
    if (epoch !== this.revisionEpoch) return;
    if (response.status === 304) {
      if (response.etag && response.etag !== capturedState.etag) {
        this.replaceState({ revision: capturedState.revision, etag: response.etag });
      }
      return;
    }
    if (!response.data) return;
    const activation = await this.applyRevision(response.data, capturedState.revision, epoch);
    if (!activation || epoch !== this.revisionEpoch) return;
    this.commitActivation({
      revision: activation.revision,
      etag: response.etag,
    }, activation);
  }

  private async applyRevision(
    next: PortalRevisionIdentity,
    previous: PortalRevisionIdentity | null,
    epoch: number,
  ): Promise<PortalRevisionActivation | null> {
    if (!previous) {
      const applied = await this.options.onReload?.(next);
      if (epoch !== this.revisionEpoch) return null;
      return this.requireAppliedRevision(applied, next);
    }
    let applied: PortalRevisionActivationResult;
    if (samePortalRevisionIdentity(previous, next)) {
      return { revision: next };
    }
    if (previous.dashboardId !== next.dashboardId || previous.publishRevision !== next.publishRevision) {
      applied = await this.options.onReload?.(next);
    } else if (previous.permissionRevision !== next.permissionRevision) {
      applied = await this.options.onRevalidatePermission?.(next);
    } else if (previous.dataRevision !== next.dataRevision) {
      applied = await this.options.onRefreshData?.(next);
    } else {
      applied = await this.options.onReload?.(next);
    }
    if (epoch !== this.revisionEpoch) return null;
    return this.requireAppliedRevision(applied, next);
  }

  private requireAppliedRevision(
    applied: PortalRevisionActivationResult,
    expected: PortalRevisionIdentity,
  ): PortalRevisionActivation {
    const activation = applied && 'revision' in applied
      ? applied as PortalRevisionActivation
      : applied
        ? { revision: applied as PortalRevisionIdentity }
        : null;
    if (!activation || !samePortalRevisionIdentity(activation.revision, expected)) {
      throw new Error('Portal revision identity mismatch after activation');
    }
    return activation;
  }

  private commitActivation(next: PortalRevisionState, activation: PortalRevisionActivation) {
    const previous = this.state;
    this.state = {
      revision: next.revision ?? null,
      etag: next.etag,
    };
    try {
      activation.commit?.();
    } catch (error) {
      this.state = previous;
      throw error;
    }
    this.options.onCommit?.(this.getState());
  }

  private replaceState(next: PortalRevisionState) {
    this.state = {
      revision: next.revision ?? null,
      etag: next.etag,
    };
    this.options.onCommit?.(this.getState());
  }

  private invalidatePendingCheck() {
    this.revisionEpoch += 1;
    this.checkInFlight = null;
  }

  private isVisible() {
    return (this.options.isVisible ?? defaultVisible)();
  }

  private setTimer(callback: () => void, delayMs: number) {
    return (this.options.setTimer ?? defaultSetTimer)(callback, delayMs);
  }

  private clearScheduled() {
    if (this.timer === null) return;
    (this.options.clearTimer ?? defaultClearTimer)(this.timer);
    this.timer = null;
  }
}

export function usePortalRevisionSync(options: PortalRevisionSyncOptions) {
  const coordinator = new PortalRevisionSyncCoordinator(options);
  const start = () => {
    coordinator.start();
    if (typeof window !== 'undefined') window.addEventListener('focus', coordinator.handleFocus);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', coordinator.handleVisibilityChange);
  };
  const stop = () => {
    coordinator.stop();
    if (typeof window !== 'undefined') window.removeEventListener('focus', coordinator.handleFocus);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', coordinator.handleVisibilityChange);
  };
  return {
    coordinator,
    start,
    stop,
    commitState: (state: PortalRevisionState) => coordinator.commitState(state),
    getState: () => coordinator.getState(),
  };
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function numberValue(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function portalThemeFromSnapshot<T extends Record<string, any>>(
  snapshot: unknown,
  fallback: T,
): T {
  const source = objectValue(snapshot);
  if (!Object.keys(source).length) return fallback;
  const chart = objectValue(source.chart);
  const canvas = objectValue(source.canvas);
  const surface = objectValue(source.surface);
  const border = objectValue(source.border);
  const text = objectValue(source.text);
  const tooltip = objectValue(source.tooltip);
  const palette = Array.isArray(chart.palette) && chart.palette.length
    ? chart.palette.map((item) => String(item))
    : fallback.palette;
  const barRadius = numberValue(chart.barRadius, fallback.chart?.barRadius ?? 4);
  return {
    ...fallback,
    id: stringValue(source.id, fallback.id),
    version: numberValue(source.version, fallback.version),
    palette,
    canvas: {
      ...fallback.canvas,
      backgroundColor: stringValue(canvas.background, fallback.canvas?.backgroundColor),
      backgroundImage: null,
    },
    component: {
      ...fallback.component,
      backgroundColor: stringValue(surface.component, fallback.component?.backgroundColor),
      borderColor: stringValue(border.subtle, fallback.component?.borderColor),
    },
    text: {
      ...fallback.text,
      primary: stringValue(text.primary, fallback.text?.primary),
      secondary: stringValue(text.secondary, fallback.text?.secondary),
      muted: stringValue(text.muted, fallback.text?.muted),
    },
    chart: {
      ...fallback.chart,
      axisColor: stringValue(chart.axis, fallback.chart?.axisColor),
      splitLineColor: stringValue(chart.grid, fallback.chart?.splitLineColor),
      roundedBars: barRadius > 0,
      barRadius,
      tooltipBackground: stringValue(tooltip.background, fallback.chart?.tooltipBackground),
      tooltipText: stringValue(tooltip.text, fallback.chart?.tooltipText),
    },
  };
}
