import { DataSource } from 'typeorm';
import {
  DashboardChangeJournalEntity,
  DashboardComponentDependencyEntity,
  DashboardComponentRevisionEntity,
  DashboardRevisionStateEntity,
  DatasetRevisionEntity,
  PermissionRevisionEntity,
} from '../../database/entities';
import { DashboardRevisionService } from './dashboard-revision.service';

function repository(initial: Record<string, unknown> | null = null) {
  let current = initial;
  return {
    findOne: jest.fn(async () => current),
    find: jest.fn(async () => []),
    create: jest.fn((value) => value),
    save: jest.fn(async (value) => { current = value; return value; }),
    delete: jest.fn(async () => ({ affected: 0 })),
  };
}

describe('DashboardRevisionService', () => {
  it('commits data revision through the supplied manager without nesting a transaction', async () => {
    const dataRevisionRepo = repository({ datasetId: 'dataset-1', dataRevision: '7' });
    const manager = {
      getRepository: jest.fn((entity) => entity === DatasetRevisionEntity ? dataRevisionRepo : repository()),
      query: jest.fn(async () => []),
    };
    const dataSource = { transaction: jest.fn() } as unknown as DataSource;
    const service = new DashboardRevisionService(dataSource);

    const next = await service.commitDataRevision('dataset-1', ['orders'], manager as never);

    expect(next).toBe('8');
    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(dataRevisionRepo.save).toHaveBeenCalledWith(expect.objectContaining({ dataRevision: '8' }));
  });

  it('locks affected dashboards once in sorted order before updating their data revision state', async () => {
    const dataRevisionRepo = repository({ datasetId: 'dataset-1', dataRevision: '7' });
    const dependencyRepo = repository();
    dependencyRepo.find.mockResolvedValue([
      { dashboardId: 'dash-b' },
      { dashboardId: 'dash-a' },
      { dashboardId: 'dash-b' },
    ]);
    const stateRepo = repository();
    stateRepo.findOne.mockImplementation(async ({ where }: any) => ({
      dashboardId: where.dashboardId,
      configRevision: '1',
      journalRevision: '0',
      journalFloorRevision: '0',
      analysisSetFingerprint: '',
      dataRevision: '0',
    }));
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === DatasetRevisionEntity) return dataRevisionRepo;
        if (entity === DashboardComponentDependencyEntity) return dependencyRepo;
        if (entity === DashboardRevisionStateEntity) return stateRepo;
        return repository();
      }),
      query: jest.fn(async () => []),
    };
    const dataSource = { transaction: jest.fn() } as unknown as DataSource;
    const service = new DashboardRevisionService(dataSource);

    await service.commitDataRevision('dataset-1', ['orders'], manager as never);

    expect(manager.query.mock.calls).toEqual([
      ['SELECT pg_advisory_xact_lock(hashtext($1))', ['dataset-revision:dataset-1']],
      ['SELECT pg_advisory_xact_lock(hashtext($1))', ['dashboard-config:dash-a']],
      ['SELECT pg_advisory_xact_lock(hashtext($1))', ['dashboard-config:dash-b']],
    ]);
    expect(manager.query.mock.invocationCallOrder[2])
      .toBeLessThan(stateRepo.findOne.mock.invocationCallOrder[0]);
  });

  it('derives dashboard dataUpdatedAt from dependent dataset revisions', async () => {
    const stateRepo = repository({
      dashboardId: 'dash-1',
      configRevision: '1',
      journalRevision: '0',
      journalFloorRevision: '0',
      analysisSetFingerprint: '',
      dataRevision: '3',
    });
    const permissionRepo = repository({ scopeKey: 'global', permissionRevision: '1' });
    const componentRepo = repository();
    const dependencyRepo = repository();
    dependencyRepo.find.mockResolvedValue([
      { dashboardId: 'dash-1', componentId: 'chart-1', datasetId: 'dataset-old' },
      { dashboardId: 'dash-1', componentId: 'chart-2', datasetId: 'dataset-new' },
    ]);
    const datasetRevisionRepo = repository();
    datasetRevisionRepo.find.mockResolvedValue([
      { datasetId: 'dataset-old', dataRevision: '1', updatedAt: new Date('2026-07-14T08:00:00.000Z') },
      { datasetId: 'dataset-new', dataRevision: '2', updatedAt: new Date('2026-07-15T09:30:00.000Z') },
    ]);
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === PermissionRevisionEntity) return permissionRepo;
        if (entity === DashboardRevisionStateEntity) return stateRepo;
        if (entity === DashboardComponentRevisionEntity) return componentRepo;
        if (entity === DashboardComponentDependencyEntity) return dependencyRepo;
        if (entity === DatasetRevisionEntity) return datasetRevisionRepo;
        return repository();
      }),
    };
    const dataSource = { transaction: jest.fn(async (callback) => callback(manager)) } as unknown as DataSource;
    const service = new DashboardRevisionService(dataSource);

    await expect(service.getRevisionContext('dash-1')).resolves.toMatchObject({
      dataRevision: '3',
      dataUpdatedAt: '2026-07-15T09:30:00.000Z',
    });
    expect(datasetRevisionRepo.find).toHaveBeenCalledWith({
      where: { datasetId: expect.any(Object) },
    });
  });

  it('locks changed analysis dashboards once in sorted order before state and journal writes', async () => {
    const dependencyRepo = repository();
    dependencyRepo.find.mockResolvedValue([
      { dashboardId: 'dash-b', componentId: 'b1', upstreamNodeIds: ['changed'] },
      { dashboardId: 'dash-a', componentId: 'a1', upstreamNodeIds: ['changed'] },
      { dashboardId: 'dash-b', componentId: 'b2', upstreamNodeIds: ['changed'] },
      { dashboardId: 'dash-c', componentId: 'c1', upstreamNodeIds: ['unchanged'] },
    ]);
    const componentRepo = repository();
    componentRepo.findOne.mockResolvedValue(null);
    const stateRepo = repository();
    stateRepo.findOne.mockImplementation(async ({ where }: any) => ({
      dashboardId: where.dashboardId,
      configRevision: '1',
      journalRevision: '0',
      journalFloorRevision: '0',
      analysisSetFingerprint: '',
      dataRevision: '0',
    }));
    const journalRepo = repository();
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === DashboardComponentDependencyEntity) return dependencyRepo;
        if (entity === DashboardComponentRevisionEntity) return componentRepo;
        if (entity === DashboardRevisionStateEntity) return stateRepo;
        if (entity === DashboardChangeJournalEntity) return journalRepo;
        return repository();
      }),
      query: jest.fn(async () => []),
    };
    const dataSource = { transaction: jest.fn() } as unknown as DataSource;
    const service = new DashboardRevisionService(dataSource);

    await service.recordAnalysisSave({
      analysisTableId: 'analysis-1',
      analysisRevision: '2',
      previousNodeFingerprints: { changed: 'old', unchanged: 'same' },
      nextNodeFingerprints: { changed: 'new', unchanged: 'same' },
    }, manager as never);

    expect(manager.query.mock.calls).toEqual([
      ['SELECT pg_advisory_xact_lock(hashtext($1))', ['dashboard-config:dash-a']],
      ['SELECT pg_advisory_xact_lock(hashtext($1))', ['dashboard-config:dash-b']],
    ]);
    expect(manager.query.mock.invocationCallOrder[1])
      .toBeLessThan(componentRepo.save.mock.invocationCallOrder[0]);
    expect(manager.query.mock.invocationCallOrder[1])
      .toBeLessThan(stateRepo.findOne.mock.invocationCallOrder[0]);
  });

  it('forces reload when sinceJournalRevision is below the retained floor', async () => {
    const stateRepo = repository({
      dashboardId: 'dash-1', configRevision: '2', journalRevision: '9', journalFloorRevision: '5',
      analysisSetFingerprint: 'analysis:1', dataRevision: '3',
    });
    const journalRepo = repository();
    const componentRepo = repository();
    const permissionRepo = repository({ scopeKey: 'global', permissionRevision: '0' });
    const manager = {
      getRepository: jest.fn((entity) => {
        if (entity === DashboardRevisionStateEntity) return stateRepo;
        if (entity === DashboardChangeJournalEntity) return journalRepo;
        if (entity === DashboardComponentRevisionEntity) return componentRepo;
        if (entity === PermissionRevisionEntity) return permissionRepo;
        return repository();
      }),
    };
    const dataSource = { transaction: jest.fn(async (callback) => callback(manager)) } as unknown as DataSource;
    const service = new DashboardRevisionService(dataSource);

    const result = await service.readChanges('dash-1', '3');

    expect(result.requiresConfigReload).toBe(true);
    expect(result.definitionChangedIds).toEqual([]);
    expect(journalRepo.find).not.toHaveBeenCalled();
  });

  it('increments permission revision for cache isolation', async () => {
    const permissionRepo = repository({ scopeKey: 'global', permissionRevision: '1' });
    const stateRepo = repository({
      dashboardId: 'dash-1', configRevision: '1', journalRevision: '0', journalFloorRevision: '0',
      analysisSetFingerprint: '', dataRevision: '0',
    });
    const componentRepo = repository();
    const manager = {
      query: jest.fn(async () => []),
      getRepository: jest.fn((entity) => {
        if (entity === PermissionRevisionEntity) return permissionRepo;
        if (entity === DashboardRevisionStateEntity) return stateRepo;
        if (entity === DashboardComponentRevisionEntity) return componentRepo;
        if (entity === DashboardChangeJournalEntity) return repository();
        return repository();
      }),
    };
    const dataSource = { transaction: jest.fn(async (callback) => callback(manager)) } as unknown as DataSource;
    const service = new DashboardRevisionService(dataSource);

    await expect(service.commitPermissionRevision({ dashboardIds: ['dash-1'] })).resolves.toBe('2');
    await expect(service.getRevisionContext('dash-1')).resolves.toMatchObject({ permissionRevision: '2' });
  });
});
