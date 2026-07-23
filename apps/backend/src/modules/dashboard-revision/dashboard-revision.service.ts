import { ConflictException, Injectable } from '@nestjs/common';
import type {
  DashboardRevisionContext,
  DashboardRevisionResponse,
  RevisionContextOptions,
} from '@sanqingqi/schemas';
import { DataSource, EntityManager, In, MoreThan } from 'typeorm';
import {
  DashboardChangeJournalEntity,
  DashboardComponentDependencyEntity,
  DashboardComponentRevisionEntity,
  DashboardPublishEntity,
  DashboardRevisionStateEntity,
  DatasetRevisionEntity,
  PermissionRevisionEntity,
} from '../../database/entities';
import { DASHBOARD_CHANGE_JOURNAL_LIMIT, RevisionCommitScope } from './dashboard-revision.types';

@Injectable()
export class DashboardRevisionService {
  constructor(private readonly dataSource: DataSource) {}

  private async inTransaction<T>(manager: EntityManager | undefined, work: (active: EntityManager) => Promise<T>): Promise<T> {
    return manager ? work(manager) : this.dataSource.transaction(work);
  }

  private increment(value: string | null | undefined): string {
    return (BigInt(value ?? '0') + 1n).toString();
  }

  private async lockDashboardConfigs(manager: EntityManager, dashboardIds: string[]): Promise<string[]> {
    const sortedDashboardIds = [...new Set(dashboardIds)].sort();
    for (const dashboardId of sortedDashboardIds) {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`dashboard-config:${dashboardId}`]);
    }
    return sortedDashboardIds;
  }

  private async state(manager: EntityManager, dashboardId: string): Promise<DashboardRevisionStateEntity> {
    const repository = manager.getRepository(DashboardRevisionStateEntity);
    let state = await repository.findOne({ where: { dashboardId } });
    if (!state) state = repository.create({ dashboardId, configRevision: '1', journalRevision: '0', journalFloorRevision: '0', analysisSetFingerprint: '', dataRevision: '0' });
    return state;
  }

  private toIsoTimestamp(value: unknown): string | undefined {
    if (!value) return undefined;
    const date = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }

  private async resolveDataUpdatedAt(
    manager: EntityManager,
    dashboardId: string,
    componentIds?: string[],
  ): Promise<string | undefined> {
    const dependencies = await manager.getRepository(DashboardComponentDependencyEntity).find({
      where: componentIds?.length
        ? { dashboardId, componentId: In(componentIds) }
        : { dashboardId },
    });
    const datasetIds = [...new Set(dependencies.map((item) => item.datasetId).filter(Boolean) as string[])];
    if (!datasetIds.length) return undefined;
    const revisions = await manager.getRepository(DatasetRevisionEntity).find({
      where: { datasetId: In(datasetIds) },
    });
    return revisions
      .map((item) => this.toIsoTimestamp(item.updatedAt))
      .filter((item): item is string => Boolean(item))
      .sort()
      .at(-1);
  }

  async getRevisionContext(
    dashboardId: string,
    componentIds?: string[],
    options?: RevisionContextOptions,
  ): Promise<DashboardRevisionContext> {
    return this.dataSource.transaction(async (manager) => {
      const state = await this.state(manager, dashboardId);
      const permission = await manager.getRepository(PermissionRevisionEntity).findOne({ where: { scopeKey: 'global' } });
      const componentRepository = manager.getRepository(DashboardComponentRevisionEntity);
      const components = await componentRepository.find({
        where: componentIds?.length ? { dashboardId, componentId: In(componentIds) } : { dashboardId },
      });
      const dataUpdatedAt = await this.resolveDataUpdatedAt(manager, dashboardId, componentIds);
      let publishRevision: string | undefined;
      if (options?.surface === 'portal') {
        if (options.publishRevision) publishRevision = options.publishRevision;
        else publishRevision = (await manager.getRepository(DashboardPublishEntity).findOne({ where: { dashboardId } }))?.activePublishRevision ?? undefined;
      }
      return {
        dashboardId,
        dashboardConfigRevision: state.configRevision,
        journalRevision: state.journalRevision,
        analysisSetFingerprint: state.analysisSetFingerprint,
        dataRevision: state.dataRevision,
        ...(dataUpdatedAt ? { dataUpdatedAt } : {}),
        permissionRevision: permission?.permissionRevision ?? '0',
        ...(publishRevision ? { publishRevision } : {}),
        components: components.map((component) => ({
          componentId: component.componentId,
          definitionRevision: component.definitionRevision,
          dataDependencyRevision: component.dataDependencyRevision,
        })),
      };
    });
  }

  async commitDataRevision(
    datasetId: string,
    changedTableIds: string[],
    manager?: EntityManager,
  ): Promise<string> {
    return this.inTransaction(manager, async (active) => {
      await active.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`dataset-revision:${datasetId}`]);
      const repository = active.getRepository(DatasetRevisionEntity);
      let revision = await repository.findOne({ where: { datasetId } });
      revision ??= repository.create({ datasetId, dataRevision: '0' });
      revision.dataRevision = this.increment(revision.dataRevision);
      await repository.save(revision);

      if (changedTableIds.length) {
        const dependencies = await active.getRepository(DashboardComponentDependencyEntity).find({ where: { datasetId } });
        const dashboardIds = await this.lockDashboardConfigs(active, dependencies.map((item) => item.dashboardId));
        for (const dashboardId of dashboardIds) {
          const state = await this.state(active, dashboardId);
          state.dataRevision = this.increment(state.dataRevision);
          await active.getRepository(DashboardRevisionStateEntity).save(state);
        }
      }
      return revision.dataRevision;
    });
  }

  async commitPermissionRevision(scope: RevisionCommitScope, manager?: EntityManager): Promise<string> {
    return this.inTransaction(manager, async (active) => {
      await active.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['permission-revision:global']);
      const repository = active.getRepository(PermissionRevisionEntity);
      let revision = await repository.findOne({ where: { scopeKey: 'global' } });
      revision ??= repository.create({ scopeKey: 'global', permissionRevision: '0' });
      revision.permissionRevision = this.increment(revision.permissionRevision);
      await repository.save(revision);
      void scope;
      return revision.permissionRevision;
    });
  }

  async recordAnalysisSave(input: {
    analysisTableId: string;
    analysisRevision: string;
    previousNodeFingerprints: Record<string, string>;
    nextNodeFingerprints: Record<string, string>;
  }, manager?: EntityManager): Promise<void> {
    await this.inTransaction(manager, async (active) => {
      const dependencies = await active.getRepository(DashboardComponentDependencyEntity).find({ where: { analysisTableId: input.analysisTableId } });
      const changedDependencies = dependencies.filter((dependency) =>
        dependency.upstreamNodeIds.some((nodeId) => input.previousNodeFingerprints[nodeId] !== input.nextNodeFingerprints[nodeId]),
      );
      await this.lockDashboardConfigs(active, changedDependencies.map((dependency) => dependency.dashboardId));
      for (const dependency of changedDependencies) {
        const repository = active.getRepository(DashboardComponentRevisionEntity);
        let component = await repository.findOne({ where: { dashboardId: dependency.dashboardId, componentId: dependency.componentId } });
        component ??= repository.create({ dashboardId: dependency.dashboardId, componentId: dependency.componentId, definitionRevision: '0', dataDependencyRevision: '0', definitionFingerprint: '' });
        component.definitionRevision = this.increment(component.definitionRevision);
        await repository.save(component);
        await this.appendJournal(active, dependency.dashboardId, { componentId: dependency.componentId, kind: 'analysis', definitionChanged: true });
      }
      void input.analysisRevision;
    });
  }

  async compareAndCommitConfig(input: {
    dashboardId: string;
    expectedConfigRevision: string;
    config: Record<string, unknown>;
    components: Array<{ componentId: string; analysisTableId?: string; inputNodeId?: string; datasetId?: string }>;
  }, manager?: EntityManager): Promise<{ configRevision: string; journalRevision: string }> {
    return this.inTransaction(manager, async (active) => {
      await this.lockDashboardConfigs(active, [input.dashboardId]);
      const state = await this.state(active, input.dashboardId);
      if (state.configRevision !== input.expectedConfigRevision) throw new ConflictException({ currentConfigRevision: state.configRevision });
      state.configRevision = this.increment(state.configRevision);
      await active.getRepository(DashboardRevisionStateEntity).save(state);
      await active.getRepository(DashboardComponentDependencyEntity).delete({ dashboardId: input.dashboardId });
      for (const component of input.components) {
        const repository = active.getRepository(DashboardComponentDependencyEntity);
        await repository.save(repository.create({
          dashboardId: input.dashboardId, componentId: component.componentId,
          analysisTableId: component.analysisTableId ?? null, inputNodeId: component.inputNodeId ?? null,
          datasetId: component.datasetId ?? null, upstreamNodeIds: [], upstreamFingerprints: {},
        }));
      }
      const journalRevision = await this.appendJournal(active, input.dashboardId, { componentId: null, kind: 'config', requiresConfigReload: true });
      void input.config;
      return { configRevision: state.configRevision, journalRevision };
    });
  }

  async readChanges(dashboardId: string, sinceJournalRevision: string): Promise<DashboardRevisionResponse> {
    return this.dataSource.transaction(async (manager) => {
      const state = await this.state(manager, dashboardId);
      const base = await this.contextFromManager(manager, state);
      if (BigInt(sinceJournalRevision) < BigInt(state.journalFloorRevision)) {
        return { ...base, definitionChangedIds: [], dataChangedIds: [], removedIds: [], requiresConfigReload: true, syncIssues: [] };
      }
      const changes = await manager.getRepository(DashboardChangeJournalEntity).find({
        where: { dashboardId, journalRevision: MoreThan(sinceJournalRevision) }, order: { journalRevision: 'ASC' },
      });
      return {
        ...base,
        definitionChangedIds: [...new Set(changes.filter((item) => item.definitionChanged && item.componentId).map((item) => item.componentId!))],
        dataChangedIds: [...new Set(changes.filter((item) => item.dataChanged && item.componentId).map((item) => item.componentId!))],
        removedIds: [...new Set(changes.filter((item) => item.removed && item.componentId).map((item) => item.componentId!))],
        requiresConfigReload: changes.some((item) => item.requiresConfigReload),
        syncIssues: [],
      };
    });
  }

  private async contextFromManager(manager: EntityManager, state: DashboardRevisionStateEntity): Promise<DashboardRevisionContext> {
    const permission = await manager.getRepository(PermissionRevisionEntity).findOne({ where: { scopeKey: 'global' } });
    const components = await manager.getRepository(DashboardComponentRevisionEntity).find({ where: { dashboardId: state.dashboardId } });
    const dataUpdatedAt = await this.resolveDataUpdatedAt(manager, state.dashboardId);
    return {
      dashboardId: state.dashboardId, dashboardConfigRevision: state.configRevision, journalRevision: state.journalRevision,
      analysisSetFingerprint: state.analysisSetFingerprint, dataRevision: state.dataRevision,
      ...(dataUpdatedAt ? { dataUpdatedAt } : {}),
      permissionRevision: permission?.permissionRevision ?? '0',
      components: components.map((item) => ({ componentId: item.componentId, definitionRevision: item.definitionRevision, dataDependencyRevision: item.dataDependencyRevision })),
    };
  }

  private async appendJournal(manager: EntityManager, dashboardId: string, change: Partial<DashboardChangeJournalEntity> & { kind: string }): Promise<string> {
    const state = await this.state(manager, dashboardId);
    state.journalRevision = this.increment(state.journalRevision);
    const repository = manager.getRepository(DashboardChangeJournalEntity);
    await repository.save(repository.create({ dashboardId, journalRevision: state.journalRevision, componentId: null, definitionChanged: false, dataChanged: false, removed: false, requiresConfigReload: false, payload: {}, ...change }));
    const floor = BigInt(state.journalRevision) > BigInt(DASHBOARD_CHANGE_JOURNAL_LIMIT)
      ? (BigInt(state.journalRevision) - BigInt(DASHBOARD_CHANGE_JOURNAL_LIMIT) + 1n).toString() : '0';
    state.journalFloorRevision = floor;
    await manager.getRepository(DashboardRevisionStateEntity).save(state);
    return state.journalRevision;
  }
}
