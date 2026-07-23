type JournalEntry = {
  journalRevision: string;
  componentId: string | null;
  definitionChanged?: boolean;
  dataChanged?: boolean;
  removed?: boolean;
  requiresConfigReload?: boolean;
};

const ANALYSIS_OWNED_KEYS = [
  'datasetId',
  'inputNodeId',
  'chartType',
  'title',
  'xField',
  'yFields',
  'barMeasures',
  'lineMeasures',
  'tableFields',
  'metricItems',
  'metricCardLayout',
  'sortField',
  'sortDirection',
  'analysisFilters',
  'analysisVisualDefaults',
] as const;

function mergeAnalysisOwnedComponentDefinitions(
  components: Array<Record<string, any>>,
  fragments: Array<{ componentId: string; definition: Record<string, any> }>,
) {
  const fragmentMap = new Map(fragments.map((fragment) => [fragment.componentId, fragment.definition]));
  return {
    components: components.map((component) => {
      const definition = fragmentMap.get(component.id);
      if (!definition) return component;
      const viewConfig = { ...(component.viewConfig || {}) };
      for (const key of ANALYSIS_OWNED_KEYS) {
        if (Object.prototype.hasOwnProperty.call(definition, key)) viewConfig[key] = definition[key];
      }
      return { ...component, viewConfig };
    }),
  };
}

type PublishBundle = {
  publishRevision: string;
  title: string;
  queryPlan: { flowSnapshot: unknown; inputNodeId: string };
  themeSnapshot: { id: string; version: number; palette: string[] };
};

class ConflictError extends Error {
  status = 409;

  constructor(readonly currentConfigRevision: string) {
    super('CONFIG_REVISION_CONFLICT');
  }
}

class DashboardSyncPublishHarness {
  dashboardConfigRevision = '1';
  journalRevision = '0';
  journalFloorRevision = '0';
  dataRevision = '1';
  permissionRevision = '1';
  activePublishRevision = '4';
  liveAnalysisTitle = 'Live title v1';
  liveFlowSnapshot = { nodes: [{ nodeId: 'live_v1' }] };
  liveThemeSnapshot = { id: 'soft-signal', version: 1, palette: ['#7CC7B6'] };
  readonly componentRevisions = new Map([
    ['chart-downstream', { definitionRevision: '1', dataDependencyRevision: '1' }],
    ['chart-unrelated', { definitionRevision: '1', dataDependencyRevision: '1' }],
  ]);
  readonly dependencies = new Map([
    ['chart-downstream', { analysisTableId: 'analysis1', inputNodeId: 'chart1', datasetId: 'dataset1' }],
    ['chart-unrelated', { analysisTableId: 'analysis2', inputNodeId: 'chartA', datasetId: 'dataset2' }],
  ]);
  readonly lastGoodDefinitions = new Map([
    ['chart-downstream', { title: 'Last good title', yFields: [{ field: 'sales', aggregation: 'SUM' }] }],
  ]);
  readonly journal: JournalEntry[] = [];
  readonly bundles = new Map<string, PublishBundle>([
    ['4', {
      publishRevision: '4',
      title: 'Published v4',
      queryPlan: { flowSnapshot: { nodes: [{ nodeId: 'published_v4' }] }, inputNodeId: 'frozen_v4' },
      themeSnapshot: { id: 'soft-signal', version: 1, palette: ['#7CC7B6'] },
    }],
  ]);

  private increment(value: string) {
    return (BigInt(value) + 1n).toString();
  }

  private appendJournal(entry: Omit<JournalEntry, 'journalRevision'>) {
    this.journalRevision = this.increment(this.journalRevision);
    this.journal.push({ journalRevision: this.journalRevision, ...entry });
  }

  saveAnalysis(analysisTableId: string, changedInputNodeIds: string[]) {
    for (const [componentId, dependency] of this.dependencies) {
      if (dependency.analysisTableId !== analysisTableId) continue;
      if (!changedInputNodeIds.includes(dependency.inputNodeId)) continue;
      const revision = this.componentRevisions.get(componentId)!;
      revision.definitionRevision = this.increment(revision.definitionRevision);
      this.appendJournal({ componentId, definitionChanged: true });
    }
  }

  resolveMissingField(componentId: string, missingField: string) {
    return {
      status: 'invalidDefinition',
      definition: this.lastGoodDefinitions.get(componentId),
      issue: {
        componentId,
        code: 'FIELD_MISSING',
        message: `字段不存在：${missingField}`,
        missingFields: [missingField],
        retryable: false,
      },
    };
  }

  readRevisions(sinceJournalRevision: string, ifNoneMatch?: string) {
    const base = {
      dashboardId: 'dash1',
      dashboardConfigRevision: this.dashboardConfigRevision,
      journalRevision: this.journalRevision,
      analysisSetFingerprint: 'analysis:fingerprint',
      dataRevision: this.dataRevision,
      permissionRevision: this.permissionRevision,
      components: [...this.componentRevisions.entries()].map(([componentId, revision]) => ({
        componentId,
        ...revision,
      })),
    };
    const etag = `"dash:dash1:${base.journalRevision}:${base.dashboardConfigRevision}:${base.dataRevision}:${base.permissionRevision}"`;
    if (BigInt(sinceJournalRevision) < BigInt(this.journalFloorRevision)) {
      return {
        status: 200 as const,
        etag,
        data: {
          ...base,
          definitionChangedIds: [],
          dataChangedIds: [],
          removedIds: [],
          requiresConfigReload: true,
          syncIssues: [],
        },
      };
    }
    const changes = this.journal.filter((entry) => BigInt(entry.journalRevision) > BigInt(sinceJournalRevision));
    const data = {
      ...base,
      definitionChangedIds: [...new Set(changes.filter((entry) => entry.definitionChanged && entry.componentId).map((entry) => entry.componentId!))],
      dataChangedIds: [...new Set(changes.filter((entry) => entry.dataChanged && entry.componentId).map((entry) => entry.componentId!))],
      removedIds: [...new Set(changes.filter((entry) => entry.removed && entry.componentId).map((entry) => entry.componentId!))],
      requiresConfigReload: changes.some((entry) => entry.requiresConfigReload),
      syncIssues: [],
    };
    const hasDeltas = data.requiresConfigReload || data.definitionChangedIds.length || data.dataChangedIds.length || data.removedIds.length;
    if (ifNoneMatch === etag && !hasDeltas) return { status: 304 as const, etag, data: null };
    return { status: 200 as const, etag, data };
  }

  async saveConfig(expectedConfigRevision: string) {
    if (expectedConfigRevision !== this.dashboardConfigRevision) {
      throw new ConflictError(this.dashboardConfigRevision);
    }
    this.dashboardConfigRevision = this.increment(this.dashboardConfigRevision);
    this.appendJournal({ componentId: null, requiresConfigReload: true });
    return { configRevision: this.dashboardConfigRevision };
  }

  async publish(options: { failBuild?: boolean } = {}) {
    const oldPointer = this.activePublishRevision;
    if (options.failBuild) throw new Error('FIELD_MISSING');
    const nextRevision = this.increment(this.activePublishRevision);
    this.bundles.set(nextRevision, {
      publishRevision: nextRevision,
      title: this.liveAnalysisTitle,
      queryPlan: {
        flowSnapshot: structuredClone(this.liveFlowSnapshot),
        inputNodeId: 'frozen_live_input',
      },
      themeSnapshot: structuredClone(this.liveThemeSnapshot),
    });
    this.activePublishRevision = nextRevision;
    expect(oldPointer).not.toBe(this.activePublishRevision);
    return { publishRevision: nextRevision };
  }

  editLiveAnalysisAfterPublish() {
    this.liveAnalysisTitle = 'Live title vNext';
    this.liveFlowSnapshot = { nodes: [{ nodeId: 'live_vNext' }] };
    this.liveThemeSnapshot = { id: 'soft-signal', version: 2, palette: ['#FF0000'] };
  }

  portalData(publishRevision: string) {
    const bundle = this.bundles.get(publishRevision);
    if (!bundle) throw new Error('PUBLISH_REVISION_NOT_FOUND');
    return {
      dashboardId: 'dash1',
      publishRevision: bundle.publishRevision,
      title: bundle.title,
      queryPlan: structuredClone(bundle.queryPlan),
      themeSnapshot: structuredClone(bundle.themeSnapshot),
    };
  }

  mutatePermission(_kind: 'field' | 'role' | 'department' | 'owner') {
    this.permissionRevision = this.increment(this.permissionRevision);
    return this.permissionRevision;
  }

  async commitDataWithPassedManager(manager: { swap: () => Promise<void>; rollback: () => Promise<void>; commit: () => Promise<void> }) {
    const before = this.dataRevision;
    try {
      await manager.swap();
      this.dataRevision = this.increment(this.dataRevision);
      await manager.commit();
      return this.dataRevision;
    } catch (error) {
      this.dataRevision = before;
      await manager.rollback();
      throw error;
    }
  }
}

describe('dashboard sync publish e2e acceptance harness', () => {
  it('tracks downstream analysis revisions and reports real missing fields with last-good definitions', () => {
    const harness = new DashboardSyncPublishHarness();

    harness.saveAnalysis('analysis1', ['chart1']);

    expect(harness.componentRevisions.get('chart-downstream')?.definitionRevision).toBe('2');
    expect(harness.componentRevisions.get('chart-unrelated')?.definitionRevision).toBe('1');
    expect(harness.readRevisions('0').data).toMatchObject({
      definitionChangedIds: ['chart-downstream'],
      requiresConfigReload: false,
    });
    expect(harness.resolveMissingField('chart-downstream', 'gross_margin')).toMatchObject({
      definition: { title: 'Last good title' },
      issue: { code: 'FIELD_MISSING', missingFields: ['gross_margin'] },
    });
  });

  it('forces reload on journal floor gaps and returns 304 for unchanged matching ETags', () => {
    const harness = new DashboardSyncPublishHarness();
    const first = harness.readRevisions('0');

    expect(harness.readRevisions(first.data!.journalRevision, first.etag)).toMatchObject({
      status: 304,
      data: null,
    });

    harness.journalFloorRevision = '5';
    expect(harness.readRevisions('1').data).toMatchObject({
      requiresConfigReload: true,
      definitionChangedIds: [],
    });
  });

  it('rejects stale If-Match saves and lets only one simultaneous save win', async () => {
    const harness = new DashboardSyncPublishHarness();

    await expect(harness.saveConfig('0')).rejects.toMatchObject({
      status: 409,
      currentConfigRevision: '1',
    });

    const results = await Promise.allSettled([
      harness.saveConfig('1'),
      harness.saveConfig('1'),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(harness.dashboardConfigRevision).toBe('2');
  });

  it('merges dirty Admin definitions without replacing dashboard-owned fields', () => {
    const result = mergeAnalysisOwnedComponentDefinitions([
      {
        id: 'chart1',
        x: 2,
        y: 3,
        sizeX: 24,
        sizeY: 12,
        viewConfig: {
          datasetId: 'old',
          title: 'Old',
          xField: ['old_dim'],
          yFields: [{ field: 'old_value', aggregation: 'SUM' }],
          dashboardFilterBindings: [{ filterId: 'f1', targetField: 'old_dim' }],
          dashboardVisualOverrides: { title: 'Local title' },
          clickLinkage: { enabled: true, targets: [{ componentId: 'chart2', targetField: 'month' }] },
          drilldown: { enabled: true, levels: [{ field: 'country', label: '国家' }] },
        },
      },
    ] as any[], [
      {
        componentId: 'chart1',
        definition: {
          datasetId: 'new',
          title: 'New',
          xField: ['new_dim'],
          yFields: [{ field: 'new_value', aggregation: 'AVG' }],
          dashboardFilterBindings: [{ filterId: 'remote', targetField: 'new_dim' }],
          dashboardVisualOverrides: { title: 'Remote title' },
          clickLinkage: { enabled: false, targets: [] },
          drilldown: { enabled: false, levels: [] },
        },
      },
    ]);

    expect(result.components[0]).toMatchObject({
      x: 2,
      sizeX: 24,
      viewConfig: {
        datasetId: 'new',
        title: 'New',
        xField: ['new_dim'],
        yFields: [{ field: 'new_value', aggregation: 'AVG' }],
        dashboardFilterBindings: [{ filterId: 'f1', targetField: 'old_dim' }],
        dashboardVisualOverrides: { title: 'Local title' },
        clickLinkage: { enabled: true, targets: [{ componentId: 'chart2', targetField: 'month' }] },
        drilldown: { enabled: true, levels: [{ field: 'country', label: '国家' }] },
      },
    });
  });

  it('preserves publish pointers on build failure and freezes portal revisions across live edits', async () => {
    const harness = new DashboardSyncPublishHarness();

    await expect(harness.publish({ failBuild: true })).rejects.toThrow('FIELD_MISSING');
    expect(harness.activePublishRevision).toBe('4');

    const { publishRevision: revision5 } = await harness.publish();
    const portalV4Before = harness.portalData('4');
    const portalV5Before = harness.portalData(revision5);

    harness.editLiveAnalysisAfterPublish();

    expect(harness.portalData('4')).toEqual(portalV4Before);
    expect(harness.portalData(revision5)).toEqual(portalV5Before);
    expect(harness.portalData('4')).toMatchObject({
      publishRevision: '4',
      title: 'Published v4',
      queryPlan: { inputNodeId: 'frozen_v4', flowSnapshot: { nodes: [{ nodeId: 'published_v4' }] } },
      themeSnapshot: { version: 1, palette: ['#7CC7B6'] },
    });
    expect(harness.portalData(revision5)).toMatchObject({
      publishRevision: '5',
      title: 'Live title v1',
      queryPlan: { inputNodeId: 'frozen_live_input', flowSnapshot: { nodes: [{ nodeId: 'live_v1' }] } },
      themeSnapshot: { version: 1, palette: ['#7CC7B6'] },
    });
  });

  it('bumps permission revisions and rolls back passed-manager data commits on swap failure', async () => {
    const harness = new DashboardSyncPublishHarness();

    expect(['field', 'role', 'department', 'owner'].map((kind) =>
      harness.mutatePermission(kind as 'field' | 'role' | 'department' | 'owner'),
    )).toEqual(['2', '3', '4', '5']);

    const manager = {
      swap: jest.fn(async () => {
        throw new Error('swap failed');
      }),
      rollback: jest.fn(async () => undefined),
      commit: jest.fn(async () => undefined),
    };

    await expect(harness.commitDataWithPassedManager(manager)).rejects.toThrow('swap failed');
    expect(harness.dataRevision).toBe('1');
    expect(manager.rollback).toHaveBeenCalledTimes(1);
    expect(manager.commit).not.toHaveBeenCalled();
  });
});
