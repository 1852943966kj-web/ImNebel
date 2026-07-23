export type PortalRevisionIdentity = {
  dashboardId: string;
  publishRevision: string;
  dataRevision: string;
  permissionRevision: string;
  dashboardConfigRevision?: string;
  presentationPolicyVersion?: string;
  presentationPolicyFingerprint?: string;
};

export type PortalRevisionResponse = {
  status: number;
  etag?: string;
  data: PortalRevisionIdentity | null;
};

type TimerHandle = ReturnType<typeof setTimeout> | number | unknown;

export type PortalRevisionSyncOptions = {
  initialRevision?: PortalRevisionIdentity | null;
  fetchRevision: (etag?: string) => Promise<PortalRevisionResponse>;
  onReload?: (revision: PortalRevisionIdentity) => PortalRevisionIdentity | void | Promise<PortalRevisionIdentity | void>;
  onRefreshData?: (revision: PortalRevisionIdentity) => PortalRevisionIdentity | void | Promise<PortalRevisionIdentity | void>;
  onRevalidatePermission?: (revision: PortalRevisionIdentity) => PortalRevisionIdentity | void | Promise<PortalRevisionIdentity | void>;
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
  response: { publishRevision?: unknown } | null | undefined,
  currentPublishRevision: string | null | undefined,
): boolean {
  const responseRevision = String(response?.publishRevision ?? '').trim();
  const currentRevision = String(currentPublishRevision ?? '').trim();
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
  private currentRevision: PortalRevisionIdentity | null;
  private etag: string | undefined;
  private timer: TimerHandle | null = null;
  private running = false;
  private revisionEpoch = 0;
  private checkInFlight: Promise<void> | null = null;

  constructor(private readonly options: PortalRevisionSyncOptions) {
    this.currentRevision = options.initialRevision ?? null;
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

  setCurrentRevision(revision: PortalRevisionIdentity | null | undefined) {
    this.invalidatePendingCheck();
    this.currentRevision = revision ?? null;
  }

  getCurrentRevision() {
    return this.currentRevision;
  }

  setEtag(etag: string | undefined) {
    this.invalidatePendingCheck();
    this.etag = etag;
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
    const response = await this.options.fetchRevision(this.etag);
    if (epoch !== this.revisionEpoch) return;
    if (response.status === 304) {
      if (response.etag) this.etag = response.etag;
      return;
    }
    if (!response.data) return;
    const committed = await this.applyRevision(response.data, epoch);
    if (committed && response.etag) this.etag = response.etag;
  }

  private async applyRevision(next: PortalRevisionIdentity, epoch: number): Promise<boolean> {
    const previous = this.currentRevision;
    if (!previous) {
      if (epoch !== this.revisionEpoch) return false;
      this.currentRevision = next;
      return true;
    }
    let applied: PortalRevisionIdentity | void = undefined;
    if (previous.publishRevision !== next.publishRevision) {
      applied = await this.options.onReload?.(next);
    } else if (previous.permissionRevision !== next.permissionRevision) {
      applied = await this.options.onRevalidatePermission?.(next);
    } else if (previous.dataRevision !== next.dataRevision) {
      applied = await this.options.onRefreshData?.(next);
    }
    if (epoch !== this.revisionEpoch) return false;
    this.currentRevision = applied ?? next;
    return true;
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
    setCurrentRevision: (revision: PortalRevisionIdentity | null | undefined) => coordinator.setCurrentRevision(revision),
    getCurrentRevision: () => coordinator.getCurrentRevision(),
    setEtag: (etag: string | undefined) => coordinator.setEtag(etag),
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
