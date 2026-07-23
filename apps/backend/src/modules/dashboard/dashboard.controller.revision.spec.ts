import { ConflictException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { TransformInterceptor } from '../../common/interceptors/transform.interceptor';
import { AdminGuard } from '../../common/guards/admin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { DashboardEntity, DashboardVersionEntity } from '../../database';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

function createRepository(methods: Record<string, any> = {}) {
  return {
    findOne: jest.fn(),
    find: jest.fn(),
    findAndCount: jest.fn(),
    create: jest.fn((payload: any) => ({ ...payload })),
    save: jest.fn(async (payload: any) => payload),
    delete: jest.fn(),
    remove: jest.fn(),
    count: jest.fn(),
    ...methods,
  };
}

describe('Dashboard revision HTTP contracts', () => {
  let app: INestApplication;
  const dashboardService = {
    getDashboardRevisions: jest.fn(),
    saveDashboardConfig: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [{ provide: DashboardService, useValue: dashboardService }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(AdminGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns 304 only for an unchanged matching ETag', async () => {
    dashboardService.getDashboardRevisions.mockResolvedValueOnce({ status: 304, etag: '"dash:1:9"' });

    await request(app.getHttpServer())
      .get('/api/admin/dashboards/1/revisions?sinceJournalRevision=9')
      .set('If-None-Match', '"dash:1:9"')
      .expect(304)
      .expect('ETag', '"dash:1:9"')
      .expect('Cache-Control', 'no-store');

    expect(dashboardService.getDashboardRevisions).toHaveBeenCalledWith('1', { sinceJournalRevision: '9' }, '"dash:1:9"');
  });

  it('returns changed revisions in the standard API envelope with the ETag', async () => {
    const revision = {
      dashboardId: '1',
      dashboardConfigRevision: '4',
      journalRevision: '10',
      components: [],
    };
    dashboardService.getDashboardRevisions.mockResolvedValueOnce({
      status: 200,
      etag: '"dash:1:10"',
      data: revision,
    });

    const response = await request(app.getHttpServer())
      .get('/api/admin/dashboards/1/revisions?sinceJournalRevision=9')
      .expect(200)
      .expect('ETag', '"dash:1:10"')
      .expect('Cache-Control', 'no-store');

    expect(response.body).toEqual(expect.objectContaining({
      code: 0,
      message: 'success',
      data: revision,
      requestId: expect.any(String),
    }));
  });

  it('preserves structured conflict data from stale config saves', async () => {
    dashboardService.saveDashboardConfig.mockRejectedValueOnce(new ConflictException({ currentConfigRevision: '7' }));

    const response = await request(app.getHttpServer())
      .put('/api/admin/dashboards/1/config')
      .set('If-Match', '"config:1:6"')
      .send({ components: [], filters: [], layout: [], interactions: [], drilldowns: [] })
      .expect(409);

    expect(response.body.data).toEqual({ currentConfigRevision: '7' });
    expect(dashboardService.saveDashboardConfig).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ components: [] }),
      '"config:1:6"',
    );
  });
});

describe('DashboardService config CAS', () => {
  it('rejects stale config save without modifying the version', async () => {
    const dashboardRepository = createRepository({ findOne: jest.fn().mockResolvedValue({ id: '1' }) });
    const dashboardVersionRepository = createRepository({
      findOne: jest.fn().mockResolvedValue({
        dashboardId: '1',
        isCurrent: true,
        configJson: { components: [], filters: [], layout: [], interactions: [], drilldowns: [] },
      }),
    });
    const revisionService = {
      compareAndCommitConfig: jest.fn(async () => {
        throw new ConflictException({ currentConfigRevision: '7' });
      }),
    };
    const manager = {
      getRepository: jest.fn((entity: any) => {
        if (entity === DashboardEntity) return dashboardRepository;
        if (entity === DashboardVersionEntity) return dashboardVersionRepository;
        throw new Error(`Unexpected repository ${entity?.name}`);
      }),
    };
    const dataSource = {
      transaction: jest.fn((work: (activeManager: any) => Promise<any>) => work(manager)),
    };
    const service = new DashboardService(
      dashboardRepository as any,
      dashboardVersionRepository as any,
      {} as any,
      ...Array.from({ length: 13 }, () => createRepository() as any),
      undefined as any,
      undefined as any,
      undefined as any,
      revisionService as any,
      undefined as any,
      dataSource as any,
    );

    await expect(service.saveDashboardConfig('1', {
      components: [],
      filters: [],
      layout: [],
      interactions: [],
      drilldowns: [],
    } as any, '"config:1:6"')).rejects.toBeInstanceOf(ConflictException);

    expect(dashboardVersionRepository.save).not.toHaveBeenCalled();
  });
});
