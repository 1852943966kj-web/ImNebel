import 'reflect-metadata';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { REQUIRE_PERMISSION_METADATA_KEY } from '../../common/decorators/require-permission.decorator';
import { AdminGuard } from '../../common/guards/admin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { getGlobalValidationPipeOptions } from '../../config/http.config';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

describe('Dashboard filter option HTTP contracts', () => {
  let app: INestApplication;
  let currentUser: {
    userId: string;
    adminLevel: string;
    permissionCodes: string[];
  };
  const dashboardService = {
    getDashboardFilterOptions: jest.fn(async () => ({ options: [] })),
    getDashboardDraftFilterOptions: jest.fn(async () => ({ options: [] })),
  };

  beforeAll(async () => {
    const jwtGuard = {
      canActivate: (context: {
        switchToHttp(): { getRequest(): { user?: typeof currentUser } };
      }) => {
        context.switchToHttp().getRequest().user = currentUser;
        return true;
      },
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        AdminGuard,
        { provide: DashboardService, useValue: dashboardService },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(jwtGuard)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe(getGlobalValidationPipeOptions()));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps saved option reads available to dashboard viewers', async () => {
    currentUser = {
      userId: 'dashboard-viewer',
      adminLevel: 'admin',
      permissionCodes: ['dashboard:view'],
    };

    await request(app.getHttpServer())
      .post('/api/admin/dashboards/dash-1/filter-options/filter-1')
      .send({})
      .expect(201);

    expect(dashboardService.getDashboardFilterOptions).toHaveBeenCalledWith(
      'dash-1',
      'filter-1',
      expect.objectContaining({ userId: 'dashboard-viewer', accessContext: 'adminDesign' }),
    );
  });

  it('rejects draft source definitions on the saved option endpoint', async () => {
    currentUser = {
      userId: 'dashboard-viewer',
      adminLevel: 'admin',
      permissionCodes: ['dashboard:view'],
    };

    await request(app.getHttpServer())
      .post('/api/admin/dashboards/dash-1/filter-options/filter-1')
      .send({ filterComponent: { id: 'filter-1' }, targetComponents: [] })
      .expect(400);

    expect(dashboardService.getDashboardFilterOptions).not.toHaveBeenCalled();
  });

  it('requires both dashboard editing and dataset viewing for draft option reads', async () => {
    currentUser = {
      userId: 'dashboard-editor-without-data-access',
      adminLevel: 'admin',
      permissionCodes: ['dashboard:edit'],
    };

    await request(app.getHttpServer())
      .post('/api/admin/dashboards/dash-1/filter-options/filter-1/draft')
      .send({ filterComponent: { id: 'filter-1' }, targetComponents: [] })
      .expect(403);

    expect(dashboardService.getDashboardDraftFilterOptions).not.toHaveBeenCalled();
  });

  it('routes authorized draft option reads through the dedicated service contract', async () => {
    currentUser = {
      userId: 'dashboard-data-editor',
      adminLevel: 'admin',
      permissionCodes: ['dashboard:edit', 'dataset:view'],
    };
    const filterComponent = { id: 'filter-1', innerType: 'filter', filterConfig: {} };
    const targetComponents = [{ id: 'chart-1', innerType: 'chart' }];

    await request(app.getHttpServer())
      .post('/api/admin/dashboards/dash-1/filter-options/filter-1/draft')
      .send({ filterComponent, targetComponents })
      .expect(201);

    expect(dashboardService.getDashboardDraftFilterOptions).toHaveBeenCalledWith(
      'dash-1',
      'filter-1',
      expect.objectContaining({
        userId: 'dashboard-data-editor',
        accessContext: 'adminDesign',
        filterComponent,
        targetComponents,
      }),
    );
  });

  it('declares the intended permissions on both handlers', () => {
    expect(Reflect.getMetadata(
      REQUIRE_PERMISSION_METADATA_KEY,
      DashboardController.prototype.getDashboardFilterOptions,
    )).toEqual(['dashboard:view']);
    expect(Reflect.getMetadata(
      REQUIRE_PERMISSION_METADATA_KEY,
      (DashboardController.prototype as any).getDashboardDraftFilterOptions,
    )).toEqual(['dashboard:edit', 'dataset:view']);
  });
});
