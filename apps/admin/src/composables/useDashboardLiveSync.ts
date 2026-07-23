import type {
  DashboardRevisionContext,
  DashboardRevisionResponse,
} from '@sanqingqi/schemas';
import { ANALYSIS_OWNED_KEYS } from '@sanqingqi/schemas';
import { DashboardSyncCoordinator } from '../../../shared/dashboardSyncClient';

type TimerHandle = ReturnType<typeof setTimeout> | number | unknown;

export type AdminDashboardRevisionResponse = {
  status: number;
  etag?: string;
  data: DashboardRevisionResponse | null;
};

export type DashboardConfigSaveAcknowledgement = {
  configRevision: string;
  journalRevision: string;
};

export type DashboardComponentDefinitionFragment = {
  componentId: string;
  component?: Record<string, any>;
  definition?: Record<string, any>;
  issue?: unknown;
  revision?: unknown;
};

export type AdminDashboardLiveSyncOptions = {
  initialRevision?: DashboardRevisionContext | null;
  fetchRevision: (etag?: string) => Promise<AdminDashboardRevisionResponse>;
  onRemoveComponents?: (ids: string[]) => void | Promise<void>;
  onFetchComponentDefinitions?: (ids: string[]) => Promise<DashboardComponentDefinitionFragment[]>;
  onMergeAnalysisDefinitions?: (fragments: DashboardComponentDefinitionFragment[]) => void | Promise<void>;
  onRefreshData?: (ids: string[]) => void | Promise<void>;
  onReloadConfig?: (revision: DashboardRevisionResponse) => void | Promise<void>;
  onRemoteConfigConflict?: (revision: DashboardRevisionResponse) => void | Promise<void>;
  onRevisionAccepted?: (revision: DashboardRevisionResponse, etag?: string) => void | Promise<void>;
  isDirty?: () => boolean;
  isVisible?: () => boolean;
  setTimer?: (callback: () => void, delayMs: number) => TimerHandle;
  clearTimer?: (handle: TimerHandle) => void;
  random?: () => number;
};

function clampRandom(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0.5));
}

export function nextDashboardPollDelayMs(randomValue: number = Math.random()): number {
  return Math.round(5_000 * (0.8 + clampRandom(randomValue) * 0.4));
}

export function shouldApplyAcceptedRevisionContext(
  revision: Pick<DashboardRevisionResponse, 'requiresConfigReload'>,
  isDirty: boolean,
): boolean {
  return !(revision.requiresConfigReload && isDirty);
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

function cloneValue<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value ?? null)) as T;
}

function fragmentDefinition(fragment: DashboardComponentDefinitionFragment): Record<string, any> {
  const componentViewConfig = fragment.component?.viewConfig;
  if (componentViewConfig && typeof componentViewConfig === 'object') return componentViewConfig;
  if (fragment.definition && typeof fragment.definition === 'object') return fragment.definition;
  return {};
}

function componentIds(ids: string[] | null | undefined): string[] {
  return [...new Set((ids || []).map((id) => String(id || '').trim()).filter(Boolean))];
}

function isSourceRevisionLocked(localViewConfig: Record<string, any> | null | undefined): boolean {
  return Boolean(localViewConfig?.dashboardOverrides?.lockSourceRevision);
}

function sourceUpdateAvailable(
  localViewConfig: Record<string, any> | null | undefined,
  remoteViewConfig: Record<string, any> | null | undefined,
) {
  const localSourceRef = localViewConfig?.sourceRef || {};
  const remoteSourceRef = remoteViewConfig?.sourceRef || {};
  const remoteRevision = String(remoteSourceRef.sourceRevision || remoteViewConfig?.sourceRevision || '').trim();
  const remoteFingerprint = String(remoteSourceRef.sourceFingerprint || remoteViewConfig?.sourceFingerprint || '').trim();
  const localRevision = String(localSourceRef.sourceRevision || localViewConfig?.sourceRevision || '').trim();
  const localFingerprint = String(localSourceRef.sourceFingerprint || localViewConfig?.sourceFingerprint || '').trim();
  if (!remoteRevision && !remoteFingerprint) return null;
  if (remoteRevision === localRevision && remoteFingerprint === localFingerprint) return null;
  return {
    code: 'SOURCE_UPDATE_AVAILABLE',
    message: '分析表图表已有新版本，当前看板组件已锁定快照，可手动切换为跟随最新版后更新。',
    retryable: false,
    sourceRevision: remoteRevision || undefined,
    sourceFingerprint: remoteFingerprint || undefined,
  };
}

export function mergeAnalysisOwnedViewConfig(
  localViewConfig: Record<string, any> | null | undefined,
  remoteViewConfig: Record<string, any> | null | undefined,
): Record<string, any> {
  const next = cloneValue(localViewConfig || {});
  const remote = remoteViewConfig || {};

  if (isSourceRevisionLocked(localViewConfig)) {
    const update = sourceUpdateAvailable(localViewConfig, remote);
    if (update) next.analysisSyncError = update;
    return next;
  }

  for (const key of ANALYSIS_OWNED_KEYS) {
    if (key === 'metricCardLayout' && Number(next.metricCardSchemaVersion) === 2) continue;
    if (Object.prototype.hasOwnProperty.call(remote, key)) {
      next[key] = cloneValue(remote[key]);
    }
  }

  if (Array.isArray(remote.analysisFilters)) next.filters = cloneValue(remote.analysisFilters);
  if (remote.analysisVisualDefaults && typeof remote.analysisVisualDefaults === 'object') {
    next.customStyle = cloneValue(remote.analysisVisualDefaults);
  }
  if (Array.isArray(remote.yFields)) {
    const primaryMeasure = remote.yFields[0] || {};
    next.aggregation = primaryMeasure.aggregation || next.aggregation || 'SUM';
    next.yAggregations = Object.fromEntries(
      remote.yFields
        .filter((measure: any) => measure?.field)
        .map((measure: any) => [measure.field, measure.aggregation || 'SUM']),
    );
    if (primaryMeasure.unit !== undefined) next.valueUnit = primaryMeasure.unit;
    if (primaryMeasure.unitSuffix !== undefined || primaryMeasure.valueSuffix !== undefined) {
      next.valueSuffix = primaryMeasure.unitSuffix ?? primaryMeasure.valueSuffix;
    }
    if (primaryMeasure.decimalPlaces !== undefined) next.decimalPlaces = primaryMeasure.decimalPlaces;
  }
  if (remote.availableFilterFields !== undefined) next.availableFilterFields = cloneValue(remote.availableFilterFields);
  if (remote.analysisDefinitionFingerprint !== undefined) next.analysisDefinitionFingerprint = remote.analysisDefinitionFingerprint;
  if (remote.analysisSyncError !== undefined) next.analysisSyncError = cloneValue(remote.analysisSyncError);

  return next;
}

export function mergeAnalysisOwnedComponentDefinitions<T extends { id?: string; componentCode?: string; componentId?: string; viewConfig?: Record<string, any> }>(
  components: T[],
  fragments: DashboardComponentDefinitionFragment[],
): { components: T[]; changedIds: string[] } {
  const fragmentMap = new Map<string, DashboardComponentDefinitionFragment>();
  fragments.forEach((fragment) => {
    const id = String(fragment.componentId || '').trim();
    if (id) fragmentMap.set(id, fragment);
  });

  const changedIds: string[] = [];
  const merged = components.map((component) => {
    const id = String(component.id || component.componentCode || component.componentId || '').trim();
    const fragment = fragmentMap.get(id);
    if (!fragment) return component;
    changedIds.push(id);
    return {
      ...component,
      viewConfig: mergeAnalysisOwnedViewConfig(component.viewConfig, fragmentDefinition(fragment)),
    };
  });

  return { components: merged, changedIds };
}

export class AdminDashboardDraftPersistenceCoordinator<TResult> {
  private queueTail: Promise<TResult> | null = null;
  private queueTailSnapshotKey: string | undefined;

  run(operation: () => Promise<TResult>, snapshotKey?: string): Promise<TResult> {
    if (this.queueTail) return this.queueTail;
    return this.append(operation, snapshotKey);
  }

  hasPending(): boolean {
    return this.queueTail !== null;
  }

  flush(snapshotKey: string, operation: () => Promise<TResult>): Promise<TResult> {
    if (this.queueTail && this.queueTailSnapshotKey === snapshotKey) return this.queueTail;
    return this.append(operation, snapshotKey);
  }

  private append(operation: () => Promise<TResult>, snapshotKey?: string): Promise<TResult> {
    const predecessor = this.queueTail;
    let request: Promise<TResult>;
    if (predecessor) {
      request = predecessor.then(operation);
    } else {
      try {
        request = Promise.resolve(operation());
      } catch (error) {
        request = Promise.reject(error);
      }
    }
    const entry = {} as { promise: Promise<TResult> };
    entry.promise = request.finally(() => {
      if (this.queueTail !== entry.promise) return;
      this.queueTail = null;
      this.queueTailSnapshotKey = undefined;
    });
    this.queueTail = entry.promise;
    this.queueTailSnapshotKey = snapshotKey;
    return entry.promise;
  }
}

export class AdminDashboardLiveSyncCoordinator {
  private currentRevision: DashboardRevisionContext | null;
  private etag: string | undefined;
  private timer: TimerHandle | null = null;
  private running = false;
  private lifecycleGeneration = 0;
  private readonly responseCoordinator = new DashboardSyncCoordinator();

  constructor(private readonly options: AdminDashboardLiveSyncOptions) {
    this.currentRevision = options.initialRevision ?? null;
    this.handleFocus = this.handleFocus.bind(this);
    this.handleVisibilityChange = this.handleVisibilityChange.bind(this);
  }

  start() {
    this.lifecycleGeneration += 1;
    this.running = true;
    this.scheduleNext();
  }

  stop() {
    this.lifecycleGeneration += 1;
    this.running = false;
    this.responseCoordinator.beginConfig();
    this.clearScheduled();
  }

  setCurrentRevision(revision: DashboardRevisionContext | null | undefined) {
    this.responseCoordinator.beginConfig();
    this.currentRevision = revision ?? null;
  }

  getCurrentRevision() {
    return this.currentRevision;
  }

  acknowledgeLocalConfigSave(result: DashboardConfigSaveAcknowledgement) {
    this.responseCoordinator.beginConfig();
    if (!this.currentRevision) return;
    this.currentRevision = {
      ...this.currentRevision,
      dashboardConfigRevision: result.configRevision,
      journalRevision: result.journalRevision,
    };
  }

  setEtag(etag: string | undefined) {
    this.responseCoordinator.beginConfig();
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
    await this.checkNow();
    this.scheduleNext();
  }

  async checkNow() {
    if (!this.isVisible()) return;
    const lifecycleGeneration = this.lifecycleGeneration;
    const configGeneration = this.responseCoordinator.beginConfig();
    const response = await this.options.fetchRevision(this.etag);
    if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return;
    if (response.status === 304 || !response.data) {
      if (response.etag) this.etag = response.etag;
      return;
    }
    const applied = await this.applyRevision(
      response.data,
      response.etag,
      lifecycleGeneration,
      configGeneration,
    );
    if (applied && response.etag) this.etag = response.etag;
  }

  scheduleNext() {
    this.clearScheduled();
    if (!this.running || !this.isVisible()) return;
    const delay = nextDashboardPollDelayMs((this.options.random ?? Math.random)());
    this.timer = this.setTimer(async () => {
      try {
        await this.checkNow();
      } finally {
        this.scheduleNext();
      }
    }, delay);
  }

  private async applyRevision(
    next: DashboardRevisionResponse,
    etag: string | undefined,
    lifecycleGeneration: number,
    configGeneration: number,
  ) {
    const definitionChangedIds = componentIds(next.definitionChangedIds);
    const dataChangedIds = componentIds(next.dataChangedIds);
    const removedIds = componentIds(next.removedIds);

    if (next.requiresConfigReload && this.options.isDirty?.()) {
      await this.fetchAndMergeDefinitions(definitionChangedIds, lifecycleGeneration, configGeneration);
      if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return false;
      if (dataChangedIds.length) {
        await this.options.onRefreshData?.(dataChangedIds);
        if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return false;
      }
      await this.options.onRemoteConfigConflict?.(next);
      if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return false;
      await this.options.onRevisionAccepted?.(next, etag);
      if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return false;
      this.currentRevision = next;
      return true;
    }

    if (next.requiresConfigReload) {
      await this.options.onReloadConfig?.(next);
      if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return false;
      await this.options.onRevisionAccepted?.(next, etag);
      if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return false;
      this.currentRevision = next;
      return true;
    }

    if (removedIds.length) {
      await this.options.onRemoveComponents?.(removedIds);
      if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return false;
    }
    await this.fetchAndMergeDefinitions(definitionChangedIds, lifecycleGeneration, configGeneration);
    if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return false;
    if (dataChangedIds.length) {
      await this.options.onRefreshData?.(dataChangedIds);
      if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return false;
    }
    await this.options.onRevisionAccepted?.(next, etag);
    if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return false;
    this.currentRevision = next;
    return true;
  }

  private async fetchAndMergeDefinitions(
    ids: string[],
    lifecycleGeneration: number,
    configGeneration: number,
  ) {
    if (!ids.length || !this.options.onFetchComponentDefinitions) return;
    const generations = new Map(ids.map((id) => [id, this.responseCoordinator.beginComponent(id)]));
    const fragments = await this.options.onFetchComponentDefinitions(ids);
    if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return;
    const currentFragments = (fragments || []).filter((fragment) => {
      const id = String(fragment.componentId || '').trim();
      const componentGeneration = generations.get(id);
      return Boolean(componentGeneration && this.responseCoordinator.acceptComponent(id, componentGeneration, configGeneration));
    });
    if (currentFragments.length) {
      await this.options.onMergeAnalysisDefinitions?.(currentFragments);
      if (!this.runIsCurrent(lifecycleGeneration, configGeneration)) return;
    }
  }

  private runIsCurrent(lifecycleGeneration: number, configGeneration: number) {
    return this.lifecycleGeneration === lifecycleGeneration
      && this.responseCoordinator.currentConfig() === configGeneration;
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

export function useDashboardLiveSync(options: AdminDashboardLiveSyncOptions) {
  const coordinator = new AdminDashboardLiveSyncCoordinator(options);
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
    setCurrentRevision: (revision: DashboardRevisionContext | null | undefined) => coordinator.setCurrentRevision(revision),
    getCurrentRevision: () => coordinator.getCurrentRevision(),
    acknowledgeLocalConfigSave: (result: DashboardConfigSaveAcknowledgement) => coordinator.acknowledgeLocalConfigSave(result),
    setEtag: (etag: string | undefined) => coordinator.setEtag(etag),
  };
}
